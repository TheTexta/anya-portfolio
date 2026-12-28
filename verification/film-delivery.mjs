import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import { database } from "../tests/concurrency/postgres.mjs";
import { Store } from "../../dextery-infrastructure/video/store.mjs";
import { createService } from "../../dextery-infrastructure/video/service.mjs";
import gateway from "../../dextery-infrastructure/video/gateway/worker.mjs";
import { publishedVideo } from "../../dextery-infrastructure/cloudflare-assets/video.mjs";
import { publishPost } from "../src/lib/publishing/operations.server.ts";
import { parseVideoPreview, videoRequest } from "../src/lib/publishing/video.server.ts";

const migrations = "../dextery-infrastructure/video/migrations/";
const sql = file => readFileSync(migrations + file, "utf8");
const publicOrigin = "https://media.dextery.dev";
const origin = "https://film-origin.dextery.dev";

async function filmLogin(admin) {
  for (const file of ["001-video-service.sql", "002-video-progress.sql", "003-video-preview.sql"]) {
    await admin.query(sql(file));
  }
  const deletion = "004-video-delete-unused.sql";
  if (existsSync(migrations + deletion)) await admin.query(sql(deletion));
  await admin.query("create role anya_video_service login noinherit");
  const grants = sql("anya-delivery-access.sql");
  await assert.rejects(admin.query(grants), /Expected a scoped Anya video login/);
  await admin.query("rollback");
  await admin.query(sql("project-access.sql")
    .replaceAll(':"service_role"', "anya_video_service")
    .replaceAll(":'service_role'", "'anya_video_service'")
    .replaceAll(":'project'", "'anya'"));
  await admin.query(grants);
  const databaseUrl = `postgresql://anya_video_service@localhost/postgres?host=${encodeURIComponent(admin.host)}`;
  return new Store([{ id: "anya", databaseUrl }]);
}

test("VERIFY-023: the origin, edge and legacy proxy require a committed film even while revocation is down", async t => {
  const editor = randomUUID(), post = randomUUID(), video = randomUUID(), generation = randomUUID();
  const { admin, left: work } = await database(t, editor);
  const store = await filmLogin(admin);
  const token = randomUUID();
  const previousEnv = { url: process.env.ANYA_VIDEO_API_URL, token: process.env.ANYA_VIDEO_API_TOKEN };
  process.env.ANYA_VIDEO_API_URL = origin;
  process.env.ANYA_VIDEO_API_TOKEN = token;
  t.after(() => {
    if (previousEnv.url === undefined) delete process.env.ANYA_VIDEO_API_URL;
    else process.env.ANYA_VIDEO_API_URL = previousEnv.url;
    if (previousEnv.token === undefined) delete process.env.ANYA_VIDEO_API_TOKEN;
    else process.env.ANYA_VIDEO_API_TOKEN = previousEnv.token;
  });
  try {
    await store.verify();
    const path = "master.m3u8", contentType = "application/vnd.apple.mpegurl", body = "#EXTM3U\n";
    const inventory = [{ path, contentType, size: body.length, etag: '"fixture"' },
      { path: "poster.jpg", contentType: "image/jpeg", size: body.length, etag: '"fixture"' }];
    await admin.query(`insert into video_service.videos
      (id,project,filename,size,content_type,fingerprint,part_size,status,generation,assets)
      values ($1,'anya','film.mov',8,'video/quicktime','fixture',5242880,'ready',$2,$3)`,
    [video, generation, JSON.stringify(inventory)]);
    let reads = 0;
    const bucket = { get: async key => {
      reads++;
      return { key, body, size: body.length, httpMetadata: { contentType }, httpEtag: '"fixture"', etag: "fixture" };
    } };
    const service = createService({
      store, storage: { get: async () => { reads++; return { Body: body }; } },
      config: { projects: [{ id: "anya", token }], publicOrigin, apiOrigin: origin,
        previewSecret: randomUUID(), previewSeconds: 60 }, log: () => {},
    });
    let corruptPublicRead = false, revocationDown = false;
    t.mock.method(globalThis, "fetch", async (url, init) => {
      const endpoint = new URL(url);
      assert.equal(endpoint.origin, origin);
      if (revocationDown && endpoint.pathname === `/videos/${video}/unpublish`) return new Response(null, { status: 503 });
      const response = await service(new Request(url, init));
      if (!corruptPublicRead || endpoint.pathname !== `/videos/${video}` || !response.ok) return response;
      const data = await response.json();
      if (data.status === "published") data.playbackUrl += "?v=1";
      return Response.json(data);
    });
    const url = new URL(`/public/anya/${video}/${generation}/${path}`, publicOrigin);
    const poster = new URL("poster.jpg", url);
    const routes = {
      direct: request => service(request),
      gateway: request => gateway.fetch(request, { ANYA_EDGE_BYTES_ENABLED: "true", ANYA_VIDEO_BUCKET: bucket }),
      legacy: request => publishedVideo(request, url, origin),
    };
    async function check(expected) {
      const before = reads;
      for (const [route, deliver] of Object.entries(routes)) {
        for (const method of ["GET", "HEAD", "OPTIONS"]) {
          const response = await deliver(new Request(url, { method }));
          const status = expected === 200 && method === "OPTIONS" ? 204 : expected;
          assert.equal(response.status, status, `${route} ${method}`);
          assert.match(response.headers.get("cache-control"), /no-store/);
          if (method === "GET" && status === 200) assert.equal(await response.text(), body);
          else await response.body?.cancel();
        }
      }
      assert.equal(reads - before, expected === 200 ? 3 : 0);
    }
    async function rpc(name, ...values) {
      const params = values.map((_, i) => `$${i + 1}`);
      return (await work.query(`select public.${name}(${params}) as result`, values)).rows[0].result;
    }
    let syncWrites = 0;
    const client = {
      async rpc(name, args = {}) {
        const entries = Object.entries(args);
        const params = entries.map(([key], i) => `${key} => $${i + 1}`);
        const values = entries.map(([, value]) => typeof value === "object" ? JSON.stringify(value) : value);
        const call = `public.${name}(${params})`;
        try {
          const data = name === "anya_work_claim_video_retirements"
            ? (await work.query(`select * from ${call}`, values)).rows
            : (await work.query(`select ${call} as result`, values)).rows[0].result;
          return { data, error: null };
        } catch (error) {
          return { data: null, error };
        }
      },
      from(table) {
        assert.equal(table, "anya_work_video_refs");
        const filters = new Map();
        return {
          update(values) { assert.deepEqual(values, { synced: true }); return this; },
          eq(key, value) { filters.set(key, value); return this; },
          async select(columns) {
            assert.equal(columns, "video_id");
            syncWrites++;
            const { rows } = await work.query(`update public.anya_work_video_refs set synced=true
              where operation_id=$1 and video_id=$2 and desired=$3 returning video_id`,
            [filters.get("operation_id"), filters.get("video_id"), filters.get("desired")]);
            return { data: rows, error: null };
          },
        };
      },
    };
    const [{ id: category }] = (await rpc("anya_work_get_categories")).categories;
    const block = { type: "video", videoId: video };
    await work.query("insert into public.anya_work_videos(id,created_by) values ($1,$2)", [video, editor]);
    await rpc("anya_work_create_post", post, "delivery", "Delivery", category, editor);
    await rpc("anya_work_save_post", post, 0, "Delivery", category, JSON.stringify([block]));
    const loadReview = () => rpc("anya_work_review_snapshot");
    const publish = async () => publishPost(client, post, { revision: 1, review: await loadReview() }, "publish");
    const preview = parseVideoPreview(await videoRequest(`/videos/${video}/preview`), video);
    assert.equal(new URL(preview.playbackUrl).pathname, `/preview/anya/${video}/${generation}/${path}`);
    assert.ok(new URL(preview.playbackUrl).searchParams.has("signature"));
    assert.equal(await (await service(new Request(preview.playbackUrl))).text(), body);
    assert.ok(new URL(preview.posterUrl).searchParams.has("signature"));
    assert.equal((await service(new Request(preview.posterUrl, { method: "HEAD" }))).status, 200);
    corruptPublicRead = true;
    await assert.rejects(publish(), { status: 502 });
    assert.equal(syncWrites, 0);
    assert.equal((await admin.query("select * from public.anya_work_published_posts")).rowCount, 0);
    assert.equal(await store.referenceCount(video, "anya"), 0);
    await check(404);
    corruptPublicRead = false;
    async function prepare() {
      const operation = randomUUID();
      const { publishedRevision, catalogueRevision } = await loadReview();
      const review = [publishedRevision, catalogueRevision];
      await rpc("anya_work_begin_reviewed_publication", post, 1, operation, ...review);
      await store.reference(video, "anya", `anya-work:${post}:${operation}`, true);
      await work.query("update public.anya_work_video_refs set synced=true where operation_id=$1", [operation]);
      const blocks = JSON.stringify([{ ...block, playbackUrl: url.href }]);
      return { operation, finish: () => rpc("anya_work_finish_reviewed_publication", operation, blocks, ...review) };
    }
    const stale = await prepare();
    await check(404);
    await admin.query("update public.anya_work_categories set id=id where id=$1", [category]);
    await assert.rejects(stale.finish(), { code: "PT412" });
    await check(404);
    await rpc("anya_work_abort_publication", stale.operation);
    await check(404);
    revocationDown = true;
    await work.query("begin");
    const live = await publish();
    assert.equal(live.status, "published");
    assert.equal(syncWrites, 1);
    await check(404);
    await work.query("commit");
    const { rows: [{ blocks }] } = await admin.query("select blocks from public.anya_work_published_posts");
    assert.deepEqual(blocks, [{ ...block, playbackUrl: url.href, posterUrl: poster.href }]);
    await check(200);
    assert.equal((await service(new Request(poster, { method: "HEAD" }))).status, 200);
    const withdrawn = await publishPost(client, post, { revision: live.revision }, "unpublish");
    assert.equal(withdrawn.status, "draft");
    assert.equal(withdrawn.mediaCleanupPending, true);
    assert.equal(await store.referenceCount(video, "anya"), 2);
    await check(404);
    assert.equal((await service(new Request(poster, { method: "HEAD" }))).status, 404);
  } finally {
    await store.close();
  }
});
