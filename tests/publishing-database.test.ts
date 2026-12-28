import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { DEFAULT_CATEGORIES } from "../src/lib/publishing/content";
import { defaultDocument } from "../src/lib/cms/default-content";
import { defaultContact } from "../src/lib/cms/contact";

test("isolated publishing database: private drafts, atomic snapshots, durable scoped refs, stale writes, categories and resume", async () => {
  const db = new PGlite();
  const editor = "00000000-0000-4000-8000-000000000001";
  const post = "00000000-0000-4000-8000-000000000201";
  const image = "00000000-0000-4000-8000-000000000301";
  const resume = "00000000-0000-4000-8000-000000000302";
  const first = "00000000-0000-4000-8000-000000000401";
  const second = "00000000-0000-4000-8000-000000000402";
  const unpublish = "00000000-0000-4000-8000-000000000403";
  const expired = "00000000-0000-4000-8000-000000000404";
  const final = "00000000-0000-4000-8000-000000000405";
  const [film, social] = DEFAULT_CATEGORIES;
  const details = { homepageExcerpt: "Inside the film.", role: "Director", organisation: "TVM", year: "2026" };
  const rewrite = { homepageExcerpt: "🎥".repeat(300), role: "🎥".repeat(60), organisation: "A".repeat(120) };
  const decorative = { type: "image", assetId: image, alt: "", decorative: true, caption: "Opening frame" };
  const track = {kind: "captions", language: "en", vtt: "WEBVTT\n\n00:00.000 --> 00:03.000\n[Footsteps]"};
  const blocks = [
    { type: "paragraph", text: "A film project.", links: [{ start: 2, end: 6, href: "https://example.com/" }] },
    { type: "image", assetId: image, alt: "A still" },
    { type: "video", videoId: "anya-original-video", track, transcript: "Footsteps in the hall." },
    decorative,
  ];
  const published = [
    blocks[0], blocks[1],
    { ...blocks[2], playbackUrl: "https://media.example.test/anya/video/index.m3u8", posterUrl: "https://media.example.test/anya/video/poster.webp" },
    { ...decorative, url: "https://media.example.test/still.webp" },
  ];
  async function call<T = unknown>(name: string, params: unknown[] = []): Promise<T> {
    const placeholders = params.map((_, index) => `$${index + 1}`).join(", ");
    return (await db.query<{ result: T }>(`select public.${name}(${placeholders}) as result`, params)).rows[0]!.result;
  }
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema public, auth to anon, authenticated, service_role;
      grant execute on function auth.uid() to anon, authenticated, service_role;
      insert into auth.users values ('${editor}');
    `);
    for (const filename of [
      "202611090001_anya_portfolio_cms.sql", "202612070001_anya_work_publishing.sql",
      "202612080004_anya_category_names.sql", "202612120001_anya_case_studies.sql",
      "202612120002_anya_video_retirement.sql", "202612120003_anya_draft_history.sql",
      "202612120004_anya_media_library.sql", "20261212211000_anya_contact_stills.sql",
      "20261213050101_anya_delete_post.sql", "20261213050102_anya_media_removal.sql",
      "20261213230000_anya_contact.sql", "20261226000100_anya_project_details.sql",
      "20261227000100_anya_contact_links.sql", "20261227000300_anya_work_image_dimensions.sql",
    ]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${filename}`, import.meta.url), "utf8"));
    }
    await db.exec(`insert into private.anya_portfolio_editors(user_id) values ('${editor}')`);
    assert.deepEqual((await db.query("select id, name from public.anya_work_categories order by position")).rows, DEFAULT_CATEGORIES);
    await db.exec("set role service_role");
    await db.exec("begin");
    const capitalization = [
      { ...film, name: "Film Projects" }, { ...social, name: "Social Media" }, DEFAULT_CATEGORIES[2],
    ];
    await call("anya_work_set_categories", [JSON.stringify(capitalization), 0]);
    assert.deepEqual(await call("anya_work_get_categories"), { categories: capitalization, revision: 1 });
    const swap = [
      { ...film, name: "Social Media" }, { ...social, name: "Film Projects" }, DEFAULT_CATEGORIES[2],
    ];
    await call("anya_work_set_categories", [JSON.stringify(swap), 1]);
    assert.deepEqual(await call("anya_work_get_categories"), { categories: swap, revision: 2 });
    await db.exec("rollback");
    await call("anya_work_create_post", [post, "a-stable-film-slug", "First title", film.id, editor]);
    const remove = (revision: number | null, slug = "a-stable-film-slug") => call("anya_work_delete_post", [post, revision, slug]);
    await assert.rejects(db.query("delete from public.anya_work_posts where id = $1", [post]), /permission denied/);
    await assert.rejects(remove(null), /Revision conflict/);
    await assert.rejects(remove(0, "different-post"), /Revision conflict/);
    assert.equal(await call("anya_work_has_resume"), false);
    await assert.rejects(call("anya_work_save_post", [post, 0, "First title", film.id, JSON.stringify(blocks)]), /Unknown asset/);
    await db.exec(`
      insert into public.anya_work_assets(id, kind, storage_key, sha256, size, content_type, created_by)
      values ('${image}', 'image', 'work/images/${image}.webp', '${"a".repeat(64)}', 100, 'image/webp', '${editor}'),
      ('${resume}', 'pdf', 'work/resumes/${resume}.pdf', '${"b".repeat(64)}', 100, 'application/pdf', '${editor}');
      insert into public.anya_work_videos(id, created_by) values ('anya-original-video', '${editor}');
    `);
    const save = [post, 0, "First title", film.id, JSON.stringify(blocks)];
    async function assertDetailsPrivate() {
      for (const table of ["anya_work_posts", "anya_work_post_history", "anya_work_publications"]) {
        await assert.rejects(db.query(`select project_details from public.${table}`), { code: "42501" });
      }
      await assert.rejects(call("anya_work_save_post", save), { code: "42501" });
      await assert.rejects(call("anya_work_save_post", [...save, "{}"]), { code: "42501" });
    }
    for (const invalid of [
      null, [], "text", { ...details, private: "notes" }, { role: null }, { organisation: 5 },
      { homepageExcerpt: "" }, { role: " " }, { organisation: "\tTVM" }, { role: "Film\u00a0" },
      { role: "A\u0007B" }, { homepageExcerpt: "A\u007fB" }, { year: 2026 }, { year: "２０２６" },
      { year: "202" }, { year: "20260" }, { year: "202X" }, { role: rewrite.role + "a" },
      { organisation: rewrite.organisation + "a" }, { homepageExcerpt: rewrite.homepageExcerpt + "a" },
    ]) {
      await assert.rejects(call("anya_work_save_post", [...save, JSON.stringify(invalid)]),
        { code: "22023", message: "Invalid project details" }, JSON.stringify(invalid));
    }
    for (const invalid of [
      { alt: "" }, { alt: " " }, { decorative: true }, { decorative: true, alt: "A still" },
      { decorative: true, alt: " " }, { decorative: "true", alt: "" }, { decorative: false, alt: "" },
    ]) {
      await assert.rejects(call("anya_work_save_post", [post, 0, "First title", film.id,
        JSON.stringify([{ type: "image", assetId: image, ...invalid }])]), /Invalid blocks/);
    }
    for (const invalid of [
      {track: {...track, kind: "metadata"}}, {track: {...track, language: ""}}, {track: {...track, url: "https://example.test"}},
      {track: {...track, vtt: "WEBVTT"}}, {transcript: false}, {transcript: " "},
    ]) {
      await assert.rejects(call("anya_work_save_post", [post, 0, "First title", film.id,
        JSON.stringify([{ ...blocks[2], ...invalid }])]), /Invalid blocks/);
    }
    const saved = await call<{ revision: number; project_details: unknown }>("anya_work_save_post", [...save, JSON.stringify(details)]);
    assert.equal(saved.revision, 1);
    assert.deepEqual(saved.project_details, details);
    assert.deepEqual((await db.query("select project_details, blocks from public.anya_work_post_history order by revision")).rows,
      [{ project_details: {}, blocks: [] }, { project_details: details, blocks }]);
    type Upload = { id: string; createdAt: string; pending: boolean; blocked: string | null };
    const inspect = (kind: string, id: string) => call<Upload[]>("anya_inspect_uploads", [kind, 0, id]);
    const inventory = { scope: "fixture", files: [{ hash: "a".repeat(64) }, { etag: "original" }] };
    const reserve = (kind: string, id: string, date: string) => call("anya_reserve_removal", [
      kind, id, date, JSON.stringify(kind === "video" ? { scope: "fixture", files: [] } : inventory),
    ]);
    const [photo] = await inspect("image", image);
    assert.match(photo!.blocked!, /posts/);
    await assert.rejects(reserve("image", image, photo!.createdAt), /in use/);
    await assert.rejects(call("anya_work_save_post", [post, 0, "Stale", film.id, "[]"]), /Revision conflict/);
    await db.exec("set role anon");
    await assert.rejects(inspect("image", image), /permission denied/);
    await assert.rejects(reserve("image", image, photo!.createdAt), /permission denied/);
    await assert.rejects(remove(1), /permission denied/);
    for (const table of ["anya_work_posts", "anya_work_assets", "anya_work_videos", "anya_work_publications", "anya_work_video_refs", "anya_work_resume"]) {
      await assert.rejects(db.query(`select * from public.${table}`));
    }
    assert.equal((await db.query("select slug, blocks, project_details from public.anya_work_published_posts")).rows.length, 0);
    await assertDetailsPrivate();
    await assert.rejects(call("anya_work_create_post", [post, "slug", "Bad", film.id, editor]));
    await db.exec(`set role authenticated; set request.jwt.claim.sub = '${editor}'`);
    await assert.rejects(inspect("image", image), /permission denied/);
    await assert.rejects(reserve("image", image, photo!.createdAt), /permission denied/);
    await assert.rejects(remove(1), /permission denied/);
    await assertDetailsPrivate();
    const featured = {label: "", slug: "a-stable-film-slug"};
    const empty = {label: "News", slug: null};
    const homepage = {...defaultDocument, caseStudies: [featured, empty, {...empty, label: "TV"}], contactStills: []};
    const saveHome = (document: unknown, revision: number) =>
      call("anya_publish_portfolio", [JSON.stringify(document), revision]);
    await assert.rejects(saveHome(homepage, 0), /not published/);
    await assert.rejects(call("anya_work_begin_publication", [post, 1, "publish", first]));
    await assert.rejects(db.query("select * from public.anya_work_posts"));
    await db.exec("set role service_role");

    const operation = await call<{ project_details: unknown }>("anya_work_begin_publication", [post, 1, "publish", first]);
    assert.deepEqual(operation.project_details, details);
    await assert.rejects(db.query("update public.anya_work_publications set project_details = $1 where id = $2",
      [JSON.stringify({ private: "notes" }), first]), { code: "23514" });
    await assert.rejects(remove(1), /Publication in progress/);
    const firstRefs = await db.query<{ reference: string }>("select reference from public.anya_work_video_refs where operation_id = $1", [first]);
    assert.equal(firstRefs.rows[0]!.reference, `anya-work:${post}:${first}`);
    await assert.rejects(call("anya_work_save_post", [post, 1, "Racing save", film.id, "[]"]), /Publication in progress/);
    await assert.rejects(call("anya_work_begin_publication", [post, 1, "unpublish", second]), /Publication in progress/);
    await assert.rejects(call("anya_work_finish_publication", [first, JSON.stringify(published)]), /Media not ready/);
    assert.equal((await db.query("select * from public.anya_work_published_posts")).rows.length, 0);
    await db.query("update public.anya_work_video_refs set synced = true where operation_id = $1", [first]);
    await assert.rejects(call("anya_work_finish_publication", [first, "[]"]), /Media not ready/);
    const committed = await call<{ revision: number }>("anya_work_finish_publication", [first, JSON.stringify(published)]);
    assert.equal(committed.revision, 2);
    await assert.rejects(remove(2), /Unpublish first/);
    await call("anya_work_abort_publication", [first]); // uncertain commit response must not remove committed refs
    assert.equal((await db.query<{ desired: boolean }>("select desired from public.anya_work_video_refs where operation_id = $1", [first])).rows[0]!.desired, true);
    await assert.rejects(call("anya_work_finish_publication", [first, JSON.stringify(published)]), /Revision conflict/);
    await db.exec("set role anon");
    const readPublished = async () => (await db.query("select title, project_details, blocks from public.anya_work_published_posts")).rows;
    assert.deepEqual(await readPublished(), [{ title: "First title", project_details: details, blocks: published }]);
    await assert.rejects(db.query("select post_id from public.anya_work_published_posts"));
    await db.exec("set role authenticated");
    await assert.rejects(saveHome({...homepage, caseStudies:[featured, featured, empty]}, 0), /Invalid featured project/);
    await assert.rejects(saveHome({...homepage, caseStudies:[featured, {...empty, label:" "}, empty]}, 0), /Invalid tab label/);
    await saveHome(homepage, 0);
    await assert.rejects(saveHome(defaultDocument, 0), /revision conflict/);
    await db.exec("set role service_role");

    // Editing a published draft cannot change the reader's snapshot.
    await call("anya_work_save_post", [post, 2, "Private second title", social.id, JSON.stringify(blocks), JSON.stringify(rewrite)]);
    await db.exec("set role authenticated");
    assert.deepEqual(await readPublished(), [{ title: "First title", project_details: details, blocks: published }]);
    await db.exec("set role service_role");
    const kept = DEFAULT_CATEGORIES.filter((category) => category.id !== film.id);
    await assert.rejects(call("anya_work_set_categories", [JSON.stringify(kept), 0]), /foreign key/); // old snapshot still uses Film
    await call("anya_work_begin_publication", [post, 3, "publish", second]);
    await db.query("update public.anya_work_video_refs set synced = true where operation_id = $1", [second]);
    await call("anya_work_finish_publication", [second, JSON.stringify(published)]);
    assert.deepEqual(await readPublished(), [{ title: "Private second title", project_details: rewrite, blocks: published }]);
    const refs = await db.query<{ operation_id: string; desired: boolean; synced: boolean }>(
      "select operation_id, desired, synced from public.anya_work_video_refs order by operation_id",
    );
    assert.deepEqual(refs.rows, [
      { operation_id: first, desired: false, synced: false },
      { operation_id: second, desired: true, synced: true },
    ]);
    // Retired history must not permanently pin a category after both snapshots
    // and drafts moved. This also tests swapping and preserving ordered names.
    await call("anya_work_set_categories", [JSON.stringify([...kept].reverse()), 0]);
    await assert.rejects(call("anya_work_set_categories", [JSON.stringify(kept), 0]), /Category revision conflict/);
    assert.deepEqual((await db.query("select id, name from public.anya_work_categories order by position")).rows, [...kept].reverse());
    assert.equal((await db.query<{ slug: string }>("select slug from public.anya_work_posts")).rows[0]!.slug, "a-stable-film-slug");
    assert.equal((await db.query<{ revision: number }>("select revision from public.anya_work_posts")).rows[0]!.revision, 4);

    // Unpublish removes only the public snapshot; the private draft survives.
    await call("anya_work_begin_publication", [post, 4, "unpublish", unpublish]);
    await call("anya_work_finish_publication", [unpublish, "[]"]);
    assert.equal((await db.query("select * from public.anya_work_published_posts")).rows.length, 0);
    assert.equal((await db.query("select * from public.anya_work_posts")).rows.length, 1);
    await db.exec("set role authenticated");
    await saveHome(homepage, 1);
    await saveHome(defaultDocument, 2);
    assert.deepEqual((await db.query("select document from public.anya_portfolio_content")).rows, [{document:homepage}]);
    await db.exec("set role service_role");
    assert.equal((await db.query<{ desired: boolean }>("select desired from public.anya_work_video_refs where operation_id = $1", [second])).rows[0]!.desired, false);

    // A killed request is recovered by an expiring lease. Delayed completion is
    // rejected, and cleanup is specific to that stale generation.
    await call("anya_work_begin_publication", [post, 5, "publish", expired]);
    await db.query("update public.anya_work_publications set lease_until = now() - interval '1 minute' where id = $1", [expired]);
    await call("anya_work_expire_publications");
    assert.equal(await call("anya_work_touch_publication", [expired]), false);
    await assert.rejects(call("anya_work_finish_publication", [expired, JSON.stringify(published)]), /Revision conflict/);
    assert.equal((await db.query<{ desired: boolean }>("select desired from public.anya_work_video_refs where operation_id = $1", [expired])).rows[0]!.desired, false);
    await call("anya_work_begin_publication", [post, 5, "publish", final]);
    await db.query("update public.anya_work_video_refs set synced = true where operation_id = $1", [final]);
    await call("anya_work_finish_publication", [final, JSON.stringify(published)]);
    await call("anya_work_abort_publication", [expired]);
    assert.equal((await db.query<{ desired: boolean }>("select desired from public.anya_work_video_refs where operation_id = $1", [final])).rows[0]!.desired, true);

    // Replacement moves only category IDs in the public snapshot, not private
    // draft copy. It invalidates stale editors and rejects in-flight publishing.
    const privateBlocks = [{ type: "paragraph", text: "A private rewrite." }];
    await call("anya_work_save_post", [post, 6, "Never leak this private title", social.id, JSON.stringify(privateBlocks), "{}"]);
    const preparingMove = "00000000-0000-4000-8000-000000000406";
    const tvm = DEFAULT_CATEGORIES[2];
    const replacements = JSON.stringify({ [social.id]: tvm.id });
    await call("anya_work_begin_publication", [post, 7, "publish", preparingMove]);
    await assert.rejects(call("anya_work_set_categories", [JSON.stringify([tvm]), 1, replacements]), /Publication in progress/);
    await call("anya_work_abort_publication", [preparingMove]);
    await call("anya_work_set_categories", [JSON.stringify([tvm]), 1, replacements]);
    const movedDraft = (await db.query<{ revision: number; category_id: string; published_revision: number; title: string }>(
      "select revision, category_id, published_revision, title from public.anya_work_posts",
    )).rows[0]!;
    assert.equal(movedDraft.revision, 8);
    assert.equal(movedDraft.published_revision, 6);
    assert.equal(movedDraft.category_id, tvm.id);
    assert.equal(movedDraft.title, "Never leak this private title");
    const movedSnapshot = (await db.query<{ category_id: string; title: string; blocks: unknown; project_details: unknown }>(
      "select category_id, title, blocks, project_details from public.anya_work_published_posts",
    )).rows[0]!;
    assert.equal(movedSnapshot.category_id, tvm.id);
    assert.equal(movedSnapshot.title, "Private second title");
    assert.deepEqual(movedSnapshot.blocks, published);
    assert.deepEqual(movedSnapshot.project_details, rewrite);
    assert.deepEqual((await db.query("select revision, project_details from public.anya_work_post_history order by revision")).rows,
      [{}, details, details, rewrite, rewrite, rewrite, rewrite, {}, {}].map((project_details, revision) => ({ revision, project_details })));
    await assert.rejects(call("anya_work_save_post", [post, 7, "Stale category editor", tvm.id, "[]"]), /Revision conflict/);
    assert.deepEqual(await call("anya_work_get_categories"), { categories: [tvm], revision: 2 });

    // A prior publication must not lose its outstanding film retirement when
    // the editor permanently removes the withdrawn draft and all revisions.
    const withdraw = "00000000-0000-4000-8000-000000000407";
    await call("anya_work_begin_publication", [post, 8, "unpublish", withdraw]);
    await call("anya_work_finish_publication", [withdraw, "[]"]);
    await assert.rejects(remove(8), /Revision conflict/);
    const shared = "00000000-0000-4000-8000-000000000202";
    await call("anya_work_create_post", [shared, "shared", "Shared", tvm.id, editor]);
    await call("anya_work_save_post", [shared, 0, "Shared", tvm.id, JSON.stringify(blocks), JSON.stringify(details)]);
    assert.ok((await db.query("select * from public.anya_work_post_history where post_id = $1", [post])).rows.length > 1);
    const retired = await db.query("select * from public.anya_work_video_refs order by operation_id");
    assert.equal(await remove(9), post);
    assert.deepEqual((await db.query("select id, blocks from public.anya_work_posts")).rows, [{ id: shared, blocks }]);
    assert.deepEqual((await db.query("select distinct post_id from public.anya_work_post_history")).rows, [{ post_id: shared }]);
    assert.deepEqual((await db.query("select distinct post_id from public.anya_work_media_placements")).rows, [{ post_id: shared }]);
    assert.deepEqual((await db.query("select distinct post_id, deleted_post_id, category_id, title, blocks, project_details from public.anya_work_publications")).rows,
      [{ post_id: null, deleted_post_id: post, category_id: null, title: "", blocks: [], project_details: {} }]);
    await assert.rejects(db.query("update public.anya_work_publications set project_details = $1 where id = $2",
      [JSON.stringify(details), first]), { code: "23514" });
    assert.deepEqual((await db.query("select * from public.anya_work_video_refs order by operation_id")).rows, retired.rows);
    assert.equal((await db.query("select * from public.anya_work_assets where id = $1", [image])).rows.length, 1);
    const claim = "00000000-0000-4000-8000-000000000408";
    const pending = await db.query<{ operation_id: string }>("select operation_id from public.anya_work_claim_video_retirements($1)", [claim]);
    assert.ok(pending.rows.some(row => row.operation_id === final));
    assert.equal(await call("anya_work_finish_video_retirement", [final, "anya-original-video", claim, true]), true);
    await assert.rejects(remove(9), /Post not found/);
    await assert.rejects(call("anya_work_save_post", [post, 9, "Late tab", tvm.id, "[]"]), /Post not found/);
    await assert.rejects(call("anya_work_begin_publication", [post, 9, "publish", first]), /Post not found/);
    await assert.rejects(call("anya_work_create_post", [post, "different-slug", "Reused", tvm.id, editor]), /reserved/);
    await assert.rejects(call("anya_work_create_post", [withdraw, "a-stable-film-slug", "Reused", tvm.id, editor]), /reserved/);
    await call("anya_work_save_post", [shared, 1, "Empty", tvm.id, "[]"]);
    await call("anya_work_save_post", [shared, 2, "Empty", tvm.id, "[]", null]);
    assert.deepEqual((await db.query("select project_details from public.anya_work_posts")).rows, [{ project_details: details }]);
    await assert.rejects(reserve("image", image, photo!.createdAt), /in use/); // history only
    assert.equal(await call("anya_work_delete_post", [shared, 3, "shared"]), shared);
    await call("anya_work_set_categories", [JSON.stringify([film]), 2]);

    await assert.rejects(call("anya_work_replace_resume", [image]), /Invalid resume/);
    // CONTACT-008, RESUME-004: both publication orders must respect the same copy.
    await db.exec("set role authenticated");
    const revision = (await db.query<{revision:number}>("select revision from public.anya_portfolio_content")).rows[0]!.revision;
    const withContact = (message: string) => ({...defaultDocument, contact:{...defaultContact, message}});
    for (const message of ["email me", "Use LinkedIn.", "email@domain.com on LinkedIn", "email and LinkedInProfile", "email² LinkedIn", "email LinkedIn\u0303"]) {
      await assert.rejects(saveHome(withContact(message), revision), /email and LinkedIn/);
    }
    const custom = "Send an email or use LinkedIn.";
    await saveHome(withContact(custom), revision);
    await db.exec("set role service_role");
    await assert.rejects(call("anya_work_replace_resume", [resume]), /résumé/);
    assert.equal(await call("anya_work_has_resume"), false);
    await db.exec("set role authenticated");
    await saveHome(withContact(`\n${defaultContact.message}\u00a0`), revision + 1);
    await db.exec("set role service_role");
    await call("anya_work_replace_resume", [resume]);
    await db.exec("set role authenticated");
    await assert.rejects(saveHome(withContact(custom), revision + 2), /résumé/);
    await assert.rejects(saveHome(withContact(`${custom} Read my résumé².`), revision + 2), /résumé/);
    await saveHome(withContact("Try (EMAIL), “LinkedIn” or my RÉSUMÉ.".normalize("NFD")), revision + 2);
    await saveHome(defaultDocument, revision + 3);
    await db.exec("set role service_role");
    await assert.rejects(reserve("pdf", resume, (await inspect("pdf", resume))[0]!.createdAt), /in use/);
    const video = "anya-original-video";
    const [filmUpload] = await inspect("video", video);
    await assert.rejects(reserve("video", video, filmUpload!.createdAt), /in use/);
    await db.exec("update public.anya_work_video_refs set synced = true, retirement_claim = null where not desired");
    await reserve("video", video, filmUpload!.createdAt);
    assert.equal((await db.query("select * from public.anya_work_video_refs")).rows.length, retired.rows.length);
    await assert.rejects(db.query("insert into public.anya_work_videos(id, created_by) values ($1,$2)", [video, editor]), /duplicate key/);
    await assert.rejects(reserve("image", image, "2000-01-01"), /changed/);
    const linked = JSON.stringify([{ type: "paragraph", text: "Photo", links: [
      { start: 0, end: 5, href: `https://example.test/api/publishing/images/${image.replace("-", "%252D")}` },
    ] }]);
    const linkPost = "00000000-0000-4000-8000-000000000511";
    await call("anya_work_create_post", [linkPost, "linked", "Link", film.id, editor]);
    await call("anya_work_save_post", [linkPost, 0, "Link", film.id, linked]);
    await call("anya_work_save_post", [linkPost, 1, "Link", film.id, "[]"]);
    assert.equal((await inspect("image", image))[0]!.blocked, "Used by a saved link");
    await assert.rejects(reserve("image", image, photo!.createdAt), /in use/);
    await call("anya_work_delete_post", [linkPost, 2, "linked"]);
    const job = await reserve("image", image, photo!.createdAt);
    assert.deepEqual(job, { kind: "image", id: image, inventory });
    assert.equal((await inspect("image", image))[0]!.pending, true);
    assert.deepEqual(await call("anya_reserve_removal", ["image", image, photo!.createdAt, "{}"]), job);
    await call("anya_work_create_post", [claim, "new", "Late save", film.id, editor]);
    await assert.rejects(call("anya_work_save_post", [claim, 0, "Late", film.id, JSON.stringify(blocks)]), /Unknown asset/);
    await assert.rejects(call("anya_work_save_post", [claim, 0, "Late", film.id, linked]), /Unknown asset/);
    assert.equal(await call("anya_finish_removal", ["image", image]), image);
    assert.deepEqual(await inspect("image", image), []);
    await assert.rejects(reserve("image", image, photo!.createdAt), /no rows/);
    await db.query(`insert into public.anya_portfolio_assets(id, status, created_by, width, height, sha256, created_at)
      values ($1,'ready',$2,32,32,$3,now() - interval '10 minutes')`, [post, editor, "c".repeat(64)]);
    const [home] = await inspect("homepage", post);
    assert.equal(home!.blocked, null);
    await db.query("update public.anya_portfolio_assets set promotion_started = true where id = $1", [post]);
    await assert.rejects(reserve("homepage", post, home!.createdAt), /in use/);
    await db.exec("set role anon");
    assert.equal(await call("anya_work_has_resume"), true);
    await assert.rejects(db.query("select * from public.anya_work_resume"));
    await assert.rejects(call("anya_work_replace_resume", [resume]));
  } finally { await db.close(); }
});
