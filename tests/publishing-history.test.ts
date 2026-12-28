import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { SupabaseClient } from "@supabase/supabase-js";
import { HttpError } from "../src/lib/cms/http.server";
import { DEFAULT_CATEGORIES } from "../src/lib/publishing/content";
import { listHistory, readHistoryVersion, restoreDraft } from "../src/lib/publishing/history.server";
import { savePost } from "../src/lib/publishing/operations.server";

const editor = "00000000-0000-4000-8000-000000000001";
const post = "00000000-0000-4000-8000-000000000201";
const otherPost = "00000000-0000-4000-8000-000000000202";
const image = "00000000-0000-4000-8000-000000000301";
const operation = "00000000-0000-4000-8000-000000000401";
const [film, social, tvm] = DEFAULT_CATEGORIES;
const blocks = [
  { type: "paragraph", text: "A film project.", links: [{ start: 2, end: 6, href: "https://example.com/" }] },
  { type: "image", assetId: image, alt: "A still", caption: "Private image caption" },
  { type: "video", videoId: "original-video", caption: "Private film caption",
    track: {kind:"captions",language:"en",vtt:"WEBVTT\n\n00:00.100 --> 00:04.000\n[Door opens]"},
    transcript: "The door opens." },
];
const isStatus = (status: number) => (error: unknown) => error instanceof HttpError && error.status === status;

async function setup(beforeHistory?: (db: PGlite) => Promise<void>) {
  const db = new PGlite();
  const calls: string[] = [];
  async function call<T = unknown>(name: string, params: unknown[] = []): Promise<T> {
    const placeholders = params.map((_, index) => `$${index + 1}`).join(", ");
    return (await db.query<{ result: T }>(`select public.${name}(${placeholders}) as result`, params)).rows[0]!.result;
  }
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema public, auth to anon, authenticated, service_role;
      insert into auth.users values ('${editor}');
    `);
    const migrations = new URL("../supabase/migrations/", import.meta.url);
    for (const filename of (await readdir(migrations)).filter((name) => name.endsWith(".sql")).sort()) {
      if (filename === "202612120003_anya_draft_history.sql") await beforeHistory?.(db);
      await db.exec(await readFile(new URL(filename, migrations), "utf8"));
    }
    await db.exec("set role service_role");
    const client = {
      rpc: async (name: string, args: Record<string, unknown> = {}) => {
        calls.push(name);
        assert.ok(["anya_work_list_history", "anya_work_save_post"].includes(name));
        const params = Object.entries(args);
        try {
          const result = await db.query<{ result: unknown }>(
            `select public.${name}(${params.map(([key], index) => `${key} => $${index + 1}`).join(",")}) as result`,
            params.map(([_, value]) => value && typeof value === "object" ? JSON.stringify(value) : value),
          );
          return { data: result.rows[0]!.result, error: null };
        } catch (error) { return { data: null, error: { code: (error as { code: string }).code } }; }
      },
      from: (table: string) => {
        assert.equal(table, "anya_work_post_history");
        const filters: [string, unknown][] = [];
        const query = {
          select: (columns: string) => { assert.equal(columns, "title, category_id, blocks, project_details"); return query; },
          eq: (key: string, value: unknown) => { filters.push([key, value]); return query; },
          maybeSingle: async () => {
            assert.deepEqual(filters.map(([key]) => key), ["post_id", "revision"]);
            try {
              const result = await db.query(
                `select title, category_id, blocks, project_details from public.anya_work_post_history where post_id = $1 and revision = $2`,
                filters.map(([_, value]) => value),
              );
              return { data: result.rows[0] || null, error: null };
            } catch (error) { return { data: null, error: { code: (error as { code: string }).code } }; }
          },
        };
        return query;
      },
    } as unknown as SupabaseClient;
    return {
      db, client, calls, call,
      create: (id = post) => call("anya_work_create_post", [id, `stable-${id.slice(-3)}`, "Initial draft", film.id, editor]),
      media: () => db.exec(`
        insert into public.anya_work_assets(id, kind, storage_key, sha256, size, content_type, created_by)
          values ('${image}', 'image', 'work/images/${image}.webp', '${"a".repeat(64)}', 100, 'image/webp', '${editor}');
        insert into public.anya_work_videos(id, created_by) values ('original-video', '${editor}');
      `),
    };
  } catch (error) { await db.close(); throw error; }
}

test("draft history captures the initial version, manual/idle saves and existing current-state seed without media URLs", async () => {
  const seededBlocks = [
    { type: "heading", text: "Existing heading", links: [{ start: 0, end: 8, href: "https://example.com/", token: "discard" }] },
    { type: "image", assetId: image, alt: "Existing image", url: "https://private.test/?signature=secret", privateUrl: "discard" },
    { type: "video", videoId: "original-video", playbackUrl: "https://private.test/?token=secret", posterUrl: "discard", metadata: { token: "discard" } },
  ];
  const s = await setup(async (db) => {
    await db.query("select public.anya_work_create_post($1, 'existing', 'Existing draft', $2, $3)", [otherPost, film.id, editor]);
    await db.query("update public.anya_work_posts set revision = 7, blocks = $1 where id = $2", [JSON.stringify(seededBlocks), otherPost]);
  });
  try {
    const seeded = (await s.db.query<{ revision: number; blocks: unknown }>(
      "select revision, blocks from public.anya_work_post_history where post_id = $1", [otherPost],
    )).rows;
    assert.deepEqual(seeded, [{ revision: 7, blocks: [
      { type: "heading", text: "Existing heading", links: [{ start: 0, end: 8, href: "https://example.com/" }] },
      { type: "image", assetId: image, alt: "Existing image" },
      { type: "video", videoId: "original-video" },
    ] }]);
    await s.create();
    await s.media();
    await savePost(s.client, post, { revision: 0, title: "Manual save", categoryId: film.id, blocks });
    await savePost(s.client, post, { revision: 1, title: "Idle autosave", categoryId: film.id, blocks });
    assert.deepEqual(await readHistoryVersion(s.client, post, "1"), {
      revision: 1, title: "Manual save", categoryId: film.id, blocks, projectDetails: {},
    });
    await assert.rejects(readHistoryVersion(s.client, otherPost, "1"), isStatus(404));
    for (const cursor of ["01", "-1", "1e2", "2000000001"]) {
      await assert.rejects(readHistoryVersion(s.client, post, cursor), isStatus(400));
    }
    await assert.rejects(savePost(s.client, post, { revision: 1, title: "Stale", categoryId: film.id, blocks: [] }), isStatus(409));
    assert.deepEqual((await listHistory(s.client, post)).versions.map(({ revision, title }) => ({ revision, title })), [
      { revision: 2, title: "Idle autosave" }, { revision: 1, title: "Manual save" }, { revision: 0, title: "Initial draft" },
    ]);
    assert.deepEqual((await s.db.query<{ blocks: unknown }>(
      "select blocks from public.anya_work_post_history where post_id = $1 and revision = 1", [post],
    )).rows[0]!.blocks, blocks);
    assert.deepEqual((await s.db.query("select * from public.anya_work_publications")).rows, []);
    assert.deepEqual((await s.db.query("select * from public.anya_work_video_refs")).rows, []);
  } finally { await s.db.close(); }
});

test("history is read-only/service-only with RLS even if a direct read is accidentally granted", async () => {
  const s = await setup();
  try {
    await s.create();
    assert.equal((await listHistory(s.client, post)).versions.length, 1);
    await assert.rejects(s.db.query("update public.anya_work_post_history set title = 'Tampered'"), /permission denied/);
    await assert.rejects(s.db.query("delete from public.anya_work_post_history"), /permission denied/);
    await assert.rejects(s.db.query(`insert into public.anya_work_post_history
      select post_id, 99, title, category_id, blocks, saved_at from public.anya_work_post_history`), /permission denied/);
    for (const role of ["anon", "authenticated"]) {
      await s.db.exec(`set role ${role}; set request.jwt.claim.sub = '${editor}'`);
      await assert.rejects(s.db.query("select * from public.anya_work_post_history"), /permission denied/);
      await assert.rejects(s.call("anya_work_list_history", [post]), /permission denied/);
      await assert.rejects(s.db.query("select private.anya_work_record_history()"), /permission denied/);
    }
    await s.db.exec("reset role; grant select on public.anya_work_post_history to anon, authenticated");
    for (const role of ["anon", "authenticated"]) {
      await s.db.exec(`set role ${role}`);
      assert.deepEqual((await s.db.query("select * from public.anya_work_post_history")).rows, []);
    }
    await s.db.exec("reset role");
    assert.deepEqual((await s.db.query(`
      select relrowsecurity from pg_class where oid = 'public.anya_work_post_history'::regclass
    `)).rows, [{ relrowsecurity: true }]);
  } finally { await s.db.close(); }
});

test("ACCESS-018: registered dimensions survive draft, history, publication and private restore", async () => {
  const s = await setup();
  const legacyId = "00000000-0000-4000-8000-000000000302";
  const placed = { type: "image", assetId: image, alt: "A portrait", caption: "An independent caption" };
  const legacy = { ...placed, assetId: legacyId };
  const dimensions = { width: 512, height: 1024 };
  const untrusted = { width: 1024, height: 1 };
  const expected = [{ ...placed, dimensions }, legacy];
  try {
    await s.create();
    const register = (id: string, width: number | null, height: number | null) =>
      s.db.query(`insert into public.anya_work_assets(id, kind, storage_key, sha256, size, content_type, created_by, width, height)
        values ($1,'image',$2,$3,100,'image/webp',$4,$5,$6)`,
      [id, `work/images/${id}.webp`, "a".repeat(64), editor, width, height]);
    await assert.rejects(register(image, 512, null), { code: "23514" });
    await assert.rejects(register(image, 1025, 100), { code: "23514" });
    await register(image, dimensions.width, dimensions.height);
    await register(legacyId, null, null);
    // A legacy writer can omit dimensions; a supplied pair cannot override verified data.
    const submitted = [{ ...placed, dimensions: untrusted }, { ...legacy, dimensions: untrusted }];
    const saved = await s.call<{ blocks: unknown }>("anya_work_save_post", [
      post, 0, "With images", film.id, JSON.stringify(submitted),
    ]);
    assert.deepEqual(saved.blocks, expected);
    assert.deepEqual((await readHistoryVersion(s.client, post, "1")).blocks, expected);
    const { publishedRevision, catalogueRevision } = await s.call<{ publishedRevision: number; catalogueRevision: string }>("anya_work_review_snapshot");
    const review = [publishedRevision, catalogueRevision];
    await s.call("anya_work_begin_reviewed_publication", [post, 1, operation, ...review]);
    await assert.rejects(s.call("anya_work_finish_reviewed_publication", [
      operation, JSON.stringify([{ ...placed, assetId: legacyId }, legacy]), ...review,
    ]), /Media not ready/);
    await s.call("anya_work_finish_reviewed_publication", [operation, JSON.stringify([placed, legacy]), ...review]);
    await savePost(s.client, post, { revision: 2, title: "Private rewrite", categoryId: film.id, blocks: [] });
    const restored = await restoreDraft(s.client, post, { revision: 3, sourceRevision: 1 });
    assert.deepEqual(restored.blocks, expected.map(block => ({ ...block, url: `/api/admin/publishing/images/${block.assetId}` })));
    assert.deepEqual((await readHistoryVersion(s.client, post, "4")).blocks, expected);
    await s.db.exec("set role anon");
    assert.deepEqual((await s.db.query("select title, blocks from public.anya_work_published_posts")).rows,
      [{ title: "With images", blocks: expected }]);
    await assert.rejects(s.db.query("select width, height from public.anya_work_assets"), { code: "42501" });
  } finally { await s.db.close(); }
});

test("history pages use bounded exclusive revision keysets, not timestamps, and reject invalid cursors", async () => {
  const s = await setup();
  try {
    await s.create();
    await s.create(otherPost);
    // All rows share a transaction timestamp: ordering must still be unambiguous.
    await s.db.exec("begin");
    for (let revision = 0; revision < 40; revision++) {
      await savePost(s.client, post, { revision, title: `Save ${revision + 1}`, categoryId: film.id, blocks: [] });
    }
    await s.db.exec("commit");
    const first = await listHistory(s.client, post);
    assert.equal(first.versions.length, 20);
    assert.deepEqual(first.versions.map(({ revision }) => revision), Array.from({ length: 20 }, (_, index) => 40 - index));
    assert.equal(first.nextBefore, 21);
    assert.equal(new Set(first.versions.map(({ savedAt }) => savedAt)).size, 1);
    assert.deepEqual(Object.keys(first.versions[0]!).sort(), ["revision", "savedAt", "title"]);
    assert.ok(!JSON.stringify(first).includes("blocks"));
    // A newer save between requests cannot shift or duplicate the next page.
    await savePost(s.client, post, { revision: 40, title: "Newer save", categoryId: film.id, blocks: [] });
    const second = await listHistory(s.client, post, String(first.nextBefore));
    assert.deepEqual(second.versions.map(({ revision }) => revision), Array.from({ length: 20 }, (_, index) => 20 - index));
    assert.equal(second.nextBefore, 1);
    assert.deepEqual((await listHistory(s.client, post, "1")).versions.map(({ revision }) => revision), [0]);
    assert.equal((await listHistory(s.client, post, "1")).nextBefore, null);
    assert.deepEqual(await listHistory(s.client, post, "0"), { versions: [], nextBefore: null });
    assert.equal((await listHistory(s.client, post, null)).versions[0]!.revision, 41);
    for (const cursor of ["", "-1", "1.5", "1e2", " 1", "01", "NaN", "2000000001", "999999999999999999"]) {
      await assert.rejects(listHistory(s.client, post, cursor), isStatus(400));
    }
    await assert.rejects(s.call("anya_work_list_history", [post, -1]), /Invalid history cursor/);
    await assert.rejects(s.call("anya_work_list_history", [post, 2000000001]), /Invalid history cursor/);
    await assert.rejects(listHistory(s.client, "invalid"), isStatus(400));
    await assert.rejects(listHistory(s.client, image), isStatus(404));
  } finally { await s.db.close(); }
});

test("restore creates a validated new private draft, returns the full admin post and never touches publication or refs", async () => {
  const s = await setup();
  try {
    await s.create();
    await s.media();
    await savePost(s.client, post, { revision: 0, title: "Version to restore", categoryId: film.id, blocks });
    const { publishedRevision, catalogueRevision } = await s.call<{ publishedRevision: number; catalogueRevision: string }>("anya_work_review_snapshot");
    const review = [publishedRevision, catalogueRevision];
    await s.call("anya_work_begin_reviewed_publication", [post, 1, operation, ...review]);
    await s.db.exec("update public.anya_work_video_refs set synced = true where desired");
    const publishedBlocks = blocks.map((block) => block.type === "video" ? {
      ...block, playbackUrl: "https://media.example.test/published/index.m3u8",
    } : block);
    await s.call("anya_work_finish_reviewed_publication", [operation, JSON.stringify(publishedBlocks), ...review]);
    const projectDetails = { role: "Editor", homepageExcerpt: "New private excerpt." };
    await savePost(s.client, post, { revision: 2, title: "A newer private draft", categoryId: social.id, blocks: [], projectDetails });
    assert.deepEqual((await readHistoryVersion(s.client, post, "3")).projectDetails, projectDetails);
    const publicBefore = (await s.db.query("select * from public.anya_work_published_posts")).rows;
    const refsBefore = (await s.db.query("select * from public.anya_work_video_refs")).rows;
    const journalBefore = (await s.db.query("select * from public.anya_work_publications")).rows;
    const historyBefore = (await s.db.query("select * from public.anya_work_post_history order by revision")).rows;
    s.calls.length = 0;
    const restored = await restoreDraft(s.client, post, { revision: 3, sourceRevision: 1 });
    assert.deepEqual(restored, {
      id: post, title: "Version to restore", slug: "stable-201", categoryId: film.id, revision: 4,
      blocks: blocks.map((block) => block.type === "image" ? { ...block, url: `/api/admin/publishing/images/${image}` } : block),
      status: "published", hasUnpublishedChanges: true, projectDetails: {},
    });
    assert.deepEqual(s.calls, ["anya_work_save_post"]);
    assert.deepEqual((await s.db.query("select * from public.anya_work_published_posts")).rows, publicBefore);
    assert.deepEqual((await s.db.query("select * from public.anya_work_video_refs")).rows, refsBefore);
    assert.deepEqual((await s.db.query("select * from public.anya_work_publications")).rows, journalBefore);
    assert.deepEqual((await s.db.query("select * from public.anya_work_post_history where revision < 4 order by revision")).rows, historyBefore);
    assert.deepEqual((await s.db.query<{ blocks: unknown }>(
      "select blocks from public.anya_work_post_history where post_id = $1 and revision = 4", [post],
    )).rows[0]!.blocks, blocks);
    await assert.rejects(restoreDraft(s.client, post, { revision: 3, sourceRevision: 1 }), isStatus(409));
    await s.call("anya_work_begin_publication", [post, 4, "unpublish", otherPost]);
    await assert.rejects(restoreDraft(s.client, post, { revision: 4, sourceRevision: 0 }), isStatus(409));
    await s.call("anya_work_abort_publication", [otherPost]);
    const initial = await restoreDraft(s.client, post, { revision: 4, sourceRevision: 0 });
    assert.equal(initial.revision, 5);
    assert.equal(initial.title, "Initial draft");
    assert.deepEqual(initial.blocks, []);
    assert.deepEqual((await s.db.query("select * from public.anya_work_published_posts")).rows, publicBefore);
  } finally { await s.db.close(); }
});

test("restore rejects missing/cross-post versions, invalid revisions, removed categories and invalid media/content", async () => {
  const s = await setup();
  try {
    await s.create();
    await s.create(otherPost);
    await s.media();
    await savePost(s.client, post, { revision: 0, title: "Only on this post", categoryId: film.id, blocks });
    await savePost(s.client, post, { revision: 1, title: "Current", categoryId: social.id, blocks: [] });
    await assert.rejects(restoreDraft(s.client, otherPost, { revision: 0, sourceRevision: 1 }), isStatus(404));
    await assert.rejects(restoreDraft(s.client, image, { revision: 0, sourceRevision: 0 }), isStatus(404));
    await assert.rejects(restoreDraft(s.client, post, { revision: 2, sourceRevision: 99 }), isStatus(404));
    await assert.rejects(restoreDraft(s.client, "invalid", { revision: 2, sourceRevision: 1 }), isStatus(400));
    for (const value of [undefined, null, -1, 1.5, "1", NaN, Infinity, 2000000001]) {
      await assert.rejects(restoreDraft(s.client, post, { revision: value, sourceRevision: 1 }), isStatus(400));
      await assert.rejects(restoreDraft(s.client, post, { revision: 2, sourceRevision: value }), isStatus(400));
    }
    // Category retirement does not rewrite history; the historical ID is now
    // invalid and restore must fail rather than silently recategorise content.
    await s.call("anya_work_set_categories", [JSON.stringify([social, tvm]), 0, JSON.stringify({ [film.id]: social.id })]);
    await assert.rejects(restoreDraft(s.client, post, { revision: 2, sourceRevision: 1 }), isStatus(400));
    assert.equal((await listHistory(s.client, post)).versions[0]!.revision, 2);
    assert.equal((await s.db.query<{ category_id: string }>(
      "select category_id from public.anya_work_post_history where post_id = $1 and revision = 1", [post],
    )).rows[0]!.category_id, film.id);
    // Put the category back to isolate reference validation failures.
    await s.call("anya_work_set_categories", [JSON.stringify(DEFAULT_CATEGORIES), 1]);
    // Simulate inconsistent legacy data as the fixture owner; the service
    // cannot bypass the new usage-checked removal RPC.
    await assert.rejects(s.db.exec("delete from public.anya_work_assets"), /permission denied/);
    await s.db.exec("reset role; delete from public.anya_work_assets; set role service_role");
    await assert.rejects(restoreDraft(s.client, post, { revision: 2, sourceRevision: 1 }), isStatus(400));
    await s.db.exec(`insert into public.anya_work_assets(id, kind, storage_key, sha256, size, content_type, created_by)
      values ('${image}', 'image', 'work/images/${image}.webp', '${"a".repeat(64)}', 100, 'image/webp', '${editor}');
      reset role; delete from public.anya_work_videos; set role service_role;`);
    await assert.rejects(restoreDraft(s.client, post, { revision: 2, sourceRevision: 1 }), isStatus(400));
    // Owner-only corruption simulates data that no longer meets the current
    // validation contract; the service's normal save path must still reject it.
    await s.db.exec("reset role");
    await s.db.exec("alter table public.anya_work_post_history drop constraint anya_work_post_history_blocks_check");
    await s.db.query("update public.anya_work_post_history set blocks = $1 where post_id = $2 and revision = 1",
      [JSON.stringify([{ type: "paragraph", text: "Bad link", links: [{ start: 0, end: 3, href: "javascript:alert(1)" }] }]), post]);
    await s.db.exec("set role service_role");
    await assert.rejects(restoreDraft(s.client, post, { revision: 2, sourceRevision: 1 }), isStatus(400));
    assert.equal((await listHistory(s.client, post)).versions[0]!.revision, 2);
  } finally { await s.db.close(); }
});
