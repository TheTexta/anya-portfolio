import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_CATEGORIES } from "../src/lib/publishing/content";
import { deletePost, publishPost, reconcileVideoReferences, savePost } from "../src/lib/publishing/operations.server";
import { HttpError } from "../src/lib/cms/http.server";

test("permanent deletion requires an explicit, revision-bound request and exact acknowledgement", async () => {
  const id = "00000000-0000-4000-8000-000000000201";
  const input = { slug: "first-post", revision: 0, confirm: "delete-permanently" };
  let calls = 0;
  const client = { rpc: async (name: string, args: unknown) => {
    calls++;
    assert.equal(name, "anya_work_delete_post");
    assert.deepEqual(args, { p_id: id, p_slug: input.slug, p_revision: 0 });
    return { data: calls === 1 ? null : id, error: null };
  } } as unknown as SupabaseClient;
  for (const invalid of [{ confirm: true }, { revision: null }, { slug: "" }]) {
    await assert.rejects(deletePost(client, id, { ...input, ...invalid }), { status: 400 });
  }
  assert.equal(calls, 0);
  await assert.rejects(deletePost(client, id, input), { status: 503 });
  assert.equal(calls, 1);
  assert.deepEqual(await deletePost(client, id, input), { deletedId: id });
});

test("publication server converges ambiguous video writes, failed cleanup, stale attempts, and lost DB commit responses", async () => {
  const db = new PGlite();
  const originalFetch = globalThis.fetch;
  const before = { url: process.env.ANYA_VIDEO_API_URL, token: process.env.ANYA_VIDEO_API_TOKEN };
  const editor = "00000000-0000-4000-8000-000000000001";
  const post = "00000000-0000-4000-8000-000000000201";
  const categoryId = DEFAULT_CATEGORIES[0].id;
  const blocks = ["Opening", "Closing"].map(caption => ({ type: "video", videoId: "original-video", caption }));
  let loseCommitResponse = false;
  const client = {
    rpc: async (name: string, args: Record<string, unknown> = {}) => {
      const params = Object.entries(args);
      try {
        if (name === "anya_work_claim_video_retirements") {
          return { data: (await db.query("select * from public.anya_work_claim_video_retirements($1)", [args.p_claim])).rows, error: null };
        }
        const result = await db.query<{ result: unknown }>(
          `select public.${name}(${params.map(([key], index) => `${key} => $${index + 1}`).join(",")}) as result`,
          params.map(([_, value]) => value && typeof value === "object" ? JSON.stringify(value) : value),
        );
        if (name === "anya_work_finish_publication" && loseCommitResponse) {
          loseCommitResponse = false;
          return { data: null, error: { code: "FETCH_ERROR" } };
        }
        return { data: result.rows[0]!.result, error: null };
      } catch (error) { return { data: null, error: { code: (error as { code: string }).code } }; }
    },
    from: (table: string) => {
      assert.equal(table, "anya_work_video_refs");
      let selected = "*";
      let patch: Record<string, unknown> | undefined;
      const filters: [string, unknown][] = [];
      let limit = 100;
      const query = {
        select: (columns: string) => { selected = columns; return query; },
        update: (value: Record<string, unknown>) => { patch = value; return query; },
        eq: (key: string, value: unknown) => { filters.push([key, value]); return query; },
        limit: (value: number) => { limit = value; return query; },
        then: (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) => {
          const run = async () => {
            const values = Object.values(patch || {});
            const set = Object.keys(patch || {}).map((key, index) => `${key}=$${index + 1}`);
            const where = filters.map(([key, value]) => { values.push(value); return `${key}=$${values.length}`; });
            const sql = patch
              ? `update public.${table} set ${set.join(",")} where ${where.join(" and ")} returning ${selected}`
              : `select ${selected} from public.${table} where ${where.join(" and ")} limit ${limit}`;
            try { return { data: (await db.query(sql, values)).rows, error: null }; }
            catch (error) { return { data: null, error: { code: (error as { code: string }).code } }; }
          };
          return run().then(resolve, reject);
        },
      };
      return query;
    },
  } as unknown as SupabaseClient;
  const remoteRefs = new Set<string>();
  let failPublish = false;
  let badGrant: "id" | "reference" | "missing" | undefined;
  let failUnpublish = false;
  let expireDuringPublish = false;
  let previewOnly = false;
  let publishRequests = 0;
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
      insert into auth.users values ('${editor}');
    `);
    for (const filename of [
      "202611090001_anya_portfolio_cms.sql", "202612070001_anya_work_publishing.sql",
      "202612080004_anya_category_names.sql", "202612120001_anya_case_studies.sql",
      "202612120002_anya_video_retirement.sql", "202612120003_anya_draft_history.sql",
      "202612120004_anya_media_library.sql",
    ]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${filename}`, import.meta.url), "utf8"));
    }
    await db.query("select public.anya_work_create_post($1, 'stable-slug', 'First', $2, $3)", [post, categoryId, editor]);
    await db.query("insert into public.anya_work_videos(id, created_by) values ('original-video', $1)", [editor]);
    await savePost(client, post, { revision: 0, title: "First", categoryId, blocks });
    process.env.ANYA_VIDEO_API_URL = "https://video.example.test";
    process.env.ANYA_VIDEO_API_TOKEN = "project-only-token";
    globalThis.fetch = async (input, init) => {
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer project-only-token");
      const path = new URL(String(input)).pathname;
      const state = () => ({ id: "original-video", status: previewOnly ? "processing" : remoteRefs.size ? "published" : "ready",
        ...(previewOnly ? { previewReady: true } : {}), partSize: 8 * 1024 ** 2,
        ...(remoteRefs.size ? { playbackUrl: "https://media.example.test/anya/original-video/index.m3u8" } : {}) });
      if (path === "/videos/original-video" && (init?.method || "GET") === "GET") return Response.json(state());
      const { reference } = JSON.parse(init?.body as string);
      assert.match(reference, /^anya-work:00000000-0000-4000-8000-000000000201:/);
      if (path.endsWith("/publish")) {
        publishRequests++;
        remoteRefs.add(reference);
        if (expireDuringPublish) {
          expireDuringPublish = false;
          await db.exec("update public.anya_work_publications set lease_until = now() - interval '1 minute' where state = 'preparing'");
          await db.exec("select public.anya_work_expire_publications()");
        }
        if (failPublish) { failPublish = false; return new Response("ambiguous remote write", { status: 500 }); }
        if (badGrant === "missing") return Response.json(state());
        return Response.json({ ...state(), ...(badGrant === "id" ? { id: "different-video" } : {}),
          reference: badGrant === "reference" ? "different-reference" : reference });
      }
      assert.equal(path, "/videos/original-video/unpublish");
      if (failUnpublish) { failUnpublish = false; return new Response("retry later", { status: 500 }); }
      remoteRefs.delete(reference);
      return Response.json({ id: "original-video", reference, referenceCount: remoteRefs.size });
    };

    // The remote publish succeeds, but its response and first compensation fail.
    // A durable desired=false row records the exact reference for another try.
    failPublish = true; failUnpublish = true;
    await assert.rejects(publishPost(client, post, { revision: 1 }, "publish"));
    assert.equal(remoteRefs.size, 1);
    assert.equal((await db.query("select * from public.anya_work_published_posts")).rows.length, 0);
    assert.deepEqual((await db.query("select desired, synced from public.anya_work_video_refs")).rows, [{ desired: false, synced: false }]);
    assert.equal(await reconcileVideoReferences(client), true); // durable backoff also applies to editor visits
    await db.exec("update public.anya_work_video_refs set retirement_next_attempt_at = now() - interval '1 second'");
    assert.equal(await reconcileVideoReferences(client), false);
    assert.equal(remoteRefs.size, 0);

    const previousRequests = publishRequests;
    const first = await publishPost(client, post, { revision: 1 }, "publish");
    assert.equal(first.revision, 2);
    assert.equal(publishRequests - previousRequests, 1);
    const snapshot = (await db.query<{ blocks: unknown[] }>("select blocks from public.anya_work_published_posts")).rows[0]!;
    assert.deepEqual(snapshot.blocks, blocks.map(block => ({
      ...block, playbackUrl: "https://media.example.test/anya/original-video/index.m3u8",
    })));
    const firstReference = [...remoteRefs][0]!;
    await savePost(client, post, { revision: 2, title: "Second", categoryId, blocks });
    for (badGrant of ["reference", "id", "missing"] as const) {
      await assert.rejects(publishPost(client, post, { revision: 3 }, "publish"), /reference could not be confirmed/);
      assert.deepEqual([...remoteRefs], [firstReference]);
      assert.equal((await db.query<{ title: string }>("select title from public.anya_work_published_posts")).rows[0]!.title, "First");
    }
    badGrant = undefined;
    failUnpublish = true;
    const second = await publishPost(client, post, { revision: 3 }, "publish");
    assert.equal(second.revision, 4);
    assert.equal(second.mediaCleanupPending, true);
    assert.equal(remoteRefs.size, 2);
    assert.equal((await db.query<{ title: string }>("select title from public.anya_work_published_posts")).rows[0]!.title, "Second");
    await db.exec("update public.anya_work_video_refs set retirement_next_attempt_at = now() - interval '1 second' where not desired and not synced");
    assert.equal(await reconcileVideoReferences(client), false);
    assert.equal(remoteRefs.size, 1);
    assert.equal(remoteRefs.has(firstReference), false);

    // A lost database commit response must never compensate the committed
    // generation itself, even though the caller receives an error.
    await savePost(client, post, { revision: 4, title: "Third", categoryId, blocks });
    loseCommitResponse = true;
    await assert.rejects(publishPost(client, post, { revision: 5 }, "publish"));
    assert.equal(remoteRefs.size, 1);
    assert.equal((await db.query<{ title: string }>("select title from public.anya_work_published_posts")).rows[0]!.title, "Third");
    const committedReference = [...remoteRefs][0]!;

    // A worker returning after its lease expires cannot overwrite the current
    // snapshot or remove the current generation's reference.
    await savePost(client, post, { revision: 6, title: "Must remain private", categoryId, blocks });
    expireDuringPublish = true;
    await assert.rejects(publishPost(client, post, { revision: 7 }, "publish"),
      (error: unknown) => error instanceof HttpError && error.status === 409);
    assert.equal((await db.query<{ title: string }>("select title from public.anya_work_published_posts")).rows[0]!.title, "Third");
    assert.deepEqual([...remoteRefs], [committedReference]);

    // An early private preview must not admit publication or replace a live snapshot.
    previewOnly = true;
    const writesBefore = publishRequests;
    await assert.rejects(publishPost(client, post, { revision: 7 }, "publish"),
      (error: unknown) => error instanceof HttpError && error.status === 409);
    assert.equal(publishRequests, writesBefore);
    assert.deepEqual([...remoteRefs], [committedReference]);
    assert.equal((await db.query<{ title: string }>("select title from public.anya_work_published_posts")).rows[0]!.title, "Third");
  } finally {
    globalThis.fetch = originalFetch;
    if (before.url === undefined) delete process.env.ANYA_VIDEO_API_URL; else process.env.ANYA_VIDEO_API_URL = before.url;
    if (before.token === undefined) delete process.env.ANYA_VIDEO_API_TOKEN; else process.env.ANYA_VIDEO_API_TOKEN = before.token;
    await db.close();
  }
});
