import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { SupabaseClient } from "@supabase/supabase-js";
import { HttpError } from "../src/lib/cms/http.server";
import { listMedia, type MediaLibraryPage } from "../src/lib/publishing/library.server";

test("private media listing: placements, snapshots, retained journal, bounded literal search, pages and grants", async () => {
  const db = new PGlite();
  const editor = "00000000-0000-4000-8000-000000000001";
  const post = "00000000-0000-4000-8000-000000000201";
  const other = "00000000-0000-4000-8000-000000000202";
  const image = "00000000-0000-4000-8000-000000000301";
  const unplaced = "00000000-0000-4000-8000-000000000302";
  const historical = "00000000-0000-4000-8000-000000000303";
  const pdf = "00000000-0000-4000-8000-000000000304";
  const operation = "00000000-0000-4000-8000-000000000401";
  const retired = "00000000-0000-4000-8000-000000000402";
  const pending = "00000000-0000-4000-8000-000000000403";
  const category = "00000000-0000-4000-8000-000000000101";
  const blocks = [
    { type: "image", assetId: image, alt: "A 100% original still" },
    { type: "image", assetId: image, alt: "A 100% original still" }, // one placement, not two
    { type: "video", videoId: "anya-known-film", caption: "Film behind the scenes" },
  ];
  const calls: string[] = [];
  const client = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.push(name);
      const params = Object.entries(args);
      try {
        const result = await db.query<{ result: unknown }>(
          `select public.${name}(${params.map(([key], index) => `${key} => $${index + 1}`).join(",")}) as result`,
          params.map(([, value]) => value),
        );
        return { data: result.rows[0]!.result, error: null };
      } catch (error) { throw new Error(`Media RPC fixture failed: ${String(error)}`, { cause: error }); }
    },
  } as unknown as SupabaseClient;
  const list = (params: string) => listMedia(client, new URLSearchParams(params));
  async function sqlList(args: unknown[] = ["image", "", null, 12, 0]) {
    return (await db.query<{ result: MediaLibraryPage }>(
      "select public.anya_work_list_media($1,$2,$3,$4,$5) as result", args,
    )).rows[0]!.result;
  }
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
      grant usage on schema public, auth to anon, authenticated, service_role;
      alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
      insert into auth.users values ('${editor}');
    `);
    for (const filename of [
      "202611090001_anya_portfolio_cms.sql", "202612070001_anya_work_publishing.sql",
      "202612080004_anya_category_names.sql",
      "202612120003_anya_draft_history.sql", "202612120004_anya_media_library.sql",
    ]) await db.exec(await readFile(new URL(`../supabase/migrations/${filename}`, import.meta.url), "utf8"));
    await db.exec("set role service_role");
    for (const [index, id] of [image, unplaced, historical, pdf].entries()) {
      const kind = id === pdf ? "pdf" : "image";
      await db.query(`
        insert into public.anya_work_assets(id, kind, storage_key, sha256, size, content_type, created_by, created_at)
        values ($1, $2, $3, $4, 100, $5, $6, $7)
      `, [id, kind, kind === "pdf" ? `work/resumes/${id}.pdf` : `work/images/${id}.webp`,
        "a".repeat(64), kind === "pdf" ? "application/pdf" : "image/webp", editor,
        index < 2 ? "2026-12-12T10:00:00Z" : "2026-12-11T10:00:00Z"]);
    }
    await db.query("insert into public.anya_work_videos(id,created_by) values ('anya-known-film',$1), ('anya-unplaced-film',$1)", [editor]);
    for (const [id, title, slug] of [[post, "Current project", "current-project"], [other, "Other project", "other-project"]]) {
      await db.query("select public.anya_work_create_post($1,$2,$3,$4,$5)", [id, slug, title, category, editor]);
    }
    await db.query("select public.anya_work_save_post($1,0,'Current project',$2,$3)", [post, category, JSON.stringify(blocks)]);
    // Owner-only fixture setup; the application commits snapshots through its
    // existing definer RPC, not direct service-role inserts into this table.
    await db.exec("reset role");
    await db.query(`
      insert into public.anya_work_publications(id,post_id,revision,action,state,title,category_id,blocks)
      values ($1,$2,1,'publish','committed','Public project',$3,$4),
      ($5,$2,0,'publish','aborted','Retired %_ project',$3,$6),
      ($7,$8,0,'publish','preparing','Preparing project',$3,$6)
    `, [operation, post, category, JSON.stringify(blocks), retired,
      JSON.stringify([{ type: "image", assetId: historical, alt: "Historical still" }]), pending, other]);
    await db.query(`
      insert into public.anya_work_published_posts(slug,post_id,operation_id,title,category_id,blocks)
      values ('current-project',$1,$2,'Public project',$3,$4)
    `, [post, operation, category, JSON.stringify(blocks)]);
    await db.exec("set role service_role");
    const page = await list("kind=image");
    assert.equal(page.items.length, 3);
    assert.equal(page.nextOffset, null);
    assert.equal(page.historyCoverage, "saved-drafts-and-publication-journal");
    assert.deepEqual(page.items.map((item) => item.id), [unplaced, image, historical]);
    const used = page.items.find((item) => item.id === image)!;
    assert.equal(used.label, "A 100% original still");
    assert.equal(used.usageCount, 2); // duplicate blocks collapse within the same source
    assert.deepEqual(used.visibility, { draft: true, published: true, history: false, pending: false });
    assert.deepEqual(used.usedIn.map((item) => [item.title, item.visibility]), [
      ["Public project", "published"], ["Current project", "draft"],
    ]);
    assert.deepEqual(page.items[0]!.visibility, { draft: false, published: false, history: false, pending: false });
    assert.deepEqual(page.items[2]!.visibility, { draft: false, published: false, history: true, pending: true });
    assert.equal(JSON.stringify(page).includes("storage_key"), false);
    assert.equal(JSON.stringify(page).includes("sha256"), false);
    assert.equal(JSON.stringify(page).includes("created_by"), false);
    assert.equal(JSON.stringify(page).includes("safeToDelete"), false);
    assert.equal((await list("kind=image&q=100%")).items.length, 1);
    assert.equal((await list("kind=image&q=%25_")).items[0]!.id, historical);
    assert.equal((await list("kind=image&q=NO-MATCH")).items.length, 0);
    assert.equal((await list("kind=image&q=PUBLIC+PROJECT")).items[0]!.id, image);
    assert.equal((await list(`kind=image&postId=${other}`)).items[0]!.id, historical);
    assert.equal((await list("kind=video&q=behind")).items[0]!.id, "anya-known-film");
    assert.equal((await list("kind=video")).items.length, 2);
    const firstPage = await list("kind=image&limit=1");
    assert.equal(firstPage.nextOffset, 1);
    const secondPage = await list("kind=image&limit=1&offset=1");
    assert.notEqual(firstPage.items[0]!.id, secondPage.items[0]!.id);
    assert.equal((await list("kind=image&limit=1&offset=2")).nextOffset, null);

    // All retained generations count, while the response itself stays bounded.
    for (let revision = 2; revision < 17; revision++) {
      await db.query(`
        insert into public.anya_work_publications(id,post_id,revision,action,state,title,category_id,blocks)
        values (gen_random_uuid(),$1,$2,'publish','aborted','Older private snapshot',$3,$4)
      `, [post, revision, category, JSON.stringify(blocks)]);
    }
    const manyUses = (await list("kind=image&q=100%")).items[0]!;
    assert.equal(manyUses.usageCount, 17);
    assert.equal(manyUses.usedIn.length, 12);
    assert.equal(manyUses.visibility.history, true);

    // A real saved historical revision remains discoverable after its media is
    // absent from every current draft, publication, and publication journal.
    await db.exec("reset role");
    await db.query(`update public.anya_work_post_history set title = 'Saved draft history',
      blocks = $1 where post_id = $2 and revision = 0`,
    [JSON.stringify([{ type: "image", assetId: unplaced, alt: "Restorable still" }]), post]);
    await db.exec("set role service_role");
    assert.equal((await list("kind=image&q=Restorable")).items[0]!.id, unplaced);
    assert.equal((await list("kind=image&q=Restorable")).items[0]!.visibility.history, true);
    assert.equal((await list("kind=image&q=Restorable")).items[0]!.usedIn[0]!.title, "Saved draft history");

    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      await assert.rejects(sqlList(), /permission denied/);
      for (const view of ["anya_work_media_placements", "anya_work_saved_media_placements"]) {
        await assert.rejects(db.query(`select * from public.${view}`), /permission denied/);
      }
    }
    await db.exec("set role service_role");
    for (const view of ["anya_work_media_placements", "anya_work_saved_media_placements"]) {
      const { rows } = await db.query<{ readable: boolean; writable: boolean }>(`
        select has_table_privilege($1::text, 'select') as readable,
          has_table_privilege($1::text, 'insert,update,delete,truncate,references,trigger') as writable
      `, [`public.${view}`]);
      assert.deepEqual(rows, [{ readable: true, writable: false }]);
    }
    const tables = ["anya_work_assets", "anya_work_videos", "anya_work_posts", "anya_work_publications", "anya_work_post_history"];
    for (const table of tables) {
      assert.equal((await db.query<{ relrowsecurity: boolean }>("select relrowsecurity from pg_class where oid = $1::regclass", [`public.${table}`])).rows[0]!.relrowsecurity, true);
    }
    const callCount = calls.length;
    for (const params of [
      "", "kind=pdf", "kind=image&limit=0", "kind=image&limit=25", "kind=image&limit=1e1",
      "kind=image&offset=-1", "kind=image&offset=10001", "kind=image&offset=01",
      "kind=image&postId=invalid", "kind=image&q=x&q=y", "kind=image&unknown=1",
      `kind=image&q=${"a".repeat(101)}`, "kind=image&q=%0A",
    ]) await assert.rejects(list(params), (error: unknown) => error instanceof HttpError && error.status === 400);
    assert.equal(calls.length, callCount);
    for (const args of [
      ["pdf", "", null, 12, 0], ["image", "x".repeat(101), null, 12, 0],
      ["image", "", null, 25, 0], ["image", "", null, 1, 10001],
      [null, "", null, 12, 0], ["image", null, null, 12, 0],
    ]) await assert.rejects(sqlList(args), /Invalid media library query/);
  } finally { await db.close(); }
});
