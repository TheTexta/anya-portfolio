import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  homepageHistory, homepageHistoryVersion, homepageRevision, homepageUnavailable, publishHomepage, readHomepage,
  restoreHomepage, reviewHomepage, saveHomepage,
} from "../src/lib/cms/homepage.server";
import { defaultContact } from "../src/lib/cms/contact";
import { parseDocument, type PortfolioDocument, type PortfolioRecord } from "../src/lib/cms/content";

type Homepage = { draft: PortfolioRecord; published: PortfolioRecord; hasResume: boolean };
type Upload = { id: string; createdAt: string; blocked: string | null };

test("CMS-011: validate new international hosts separately and keep revision checks on the signed-in save", async t => {
  const flags = process.env;
  t.after(() => { process.env = flags; });
  process.env = { ...flags, CMS_ENABLED: "true", SUPABASE_URL: "https://database.example",
    SUPABASE_ANON_KEY: "fixture", SUPABASE_SERVICE_ROLE_KEY: "" };
  const document = parseDocument({
    version: 1, segments: [{ text: "Books", linkId: "books" }],
    links: [{ id: "books", href: "https://bücher.example:8080/private?draft=1" }],
  });
  const requests: string[] = [];
  let needed = true;
  let saveError: string | undefined;
  const member = {
    async rpc(name: string, args: unknown) {
      requests.push(name);
      assert.equal(name, "anya_homepage_save");
      assert.deepEqual(args, { p_revision: 2, p_document: document });
      if (needed) return { error: { code: "PT428" } };
      if (saveError) return { error: { code: saveError } };
      const draft = { revision: 3, updated_at: null, document };
      return { error: null, data: { draft, published: draft, hasResume: false } };
    },
  } as unknown as SupabaseClient;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    requests.push(new URL(url).pathname);
    assert.deepEqual(JSON.parse(String(init.body)), { p_hosts: ["xn--bcher-kva.example"] });
    needed = false;
    return new Response(null, { status: 204 });
  });
  await assert.rejects(saveHomepage(member, 2, document), { status: 428, message: /international/i });
  process.env.SUPABASE_SERVICE_ROLE_KEY = "local-fixture";
  saveError = "40001";
  await assert.rejects(saveHomepage(member, 2, document), { status: 409 });
  assert.deepEqual(requests, ["anya_homepage_save", "anya_homepage_save",
    "/rest/v1/rpc/anya_homepage_attest_hosts", "anya_homepage_save"]);
  saveError = "fixture_unavailable";
  needed = true;
  await assert.rejects(saveHomepage(member, 2, document), { status: 503, message: homepageUnavailable });
  saveError = undefined;
  needed = true;
  assert.deepEqual((await saveHomepage(member, 2, document)).draft.document, document);
  process.env.SUPABASE_SERVICE_ROLE_KEY = "";
  assert.deepEqual((await saveHomepage(member, 2, document)).draft.document, document);
});

test("CMS-015: incomplete or malformed homepage records cannot be used to review or restore a draft", async () => {
  const result = (data: unknown) => ({ rpc: async () => ({ data, error: null }) }) as unknown as SupabaseClient;
  const unavailable = { status: 503, message: homepageUnavailable };
  const malformed = { revision: 1, updated_at: null, document: { version: 99 } };
  await assert.rejects(readHomepage(result({ draft: malformed })), unavailable);
  await assert.rejects(homepageHistory(result(null), null), unavailable);
  const page = { versions: [{ revision: 1, updated_at: null }], nextBefore: null };
  assert.deepEqual(await homepageHistory(result({ ...page, versions: [malformed] }), null), page);
  await assert.rejects(homepageHistory(result({ ...page, versions: [{ ...malformed, revision: -1 }] }), null), unavailable);
  await assert.rejects(homepageHistoryVersion(result(malformed), 1), { status: 422 });
  for (const revision of [null, "1", -1, 1.5, 2_147_483_648]) {
    assert.throws(() => homepageRevision(revision), { status: 400 });
  }
  assert.equal(homepageRevision(0), 0);
});

test("homepage revisions isolate drafts, coordinate PDF publication and protect historical files", async () => {
  const db = new PGlite();
  const editor = "00000000-0000-4000-8000-000000000001";
  const outsider = "00000000-0000-4000-8000-000000000002";
  const image = "00000000-0000-4000-8000-000000000310";
  const pasted = "00000000-0000-4000-8000-000000000311";
  const firstPdf = "00000000-0000-4000-8000-000000000312";
  const replacement = "00000000-0000-4000-8000-000000000313";
  const otherPdf = "00000000-0000-4000-8000-000000000314";
  const retired = "00000000-0000-4000-8000-000000000315";
  const conflict = { code: "40001" };
  const denied = { code: "42501" };
  const biography = (text: string): PortfolioDocument => ({ version: 1, segments: [{ text }], links: [] });
  async function rpc<T>(name: string, ...args: unknown[]): Promise<T> {
    const params = args.map((_, index) => `$${index + 1}`).join(", ");
    return (await db.query<{ result: T }>(`select public.${name}(${params}) as result`, args)).rows[0]!.result;
  }
  async function role(name: "anon" | "authenticated" | "service_role", userId = "") {
    await db.exec(`set role ${name}; select set_config('request.jwt.claim.sub', '${userId}', false)`);
  }
  const asEditor = () => role("authenticated", editor);
  const asServer = () => role("service_role");
  const get = () => rpc<Homepage>("anya_homepage_get");
  const save = (revision: number, document: PortfolioDocument) => rpc<Homepage>("anya_homepage_save", revision, JSON.stringify(document));
  const restore = (revision: number, source: number) => rpc<Homepage>("anya_homepage_restore", revision, source);
  let catalogueRevision: string;
  const publish = (revision: number, publishedRevision: number) =>
    rpc<Homepage>("anya_homepage_publish_reviewed", revision, publishedRevision, catalogueRevision);
  const history = (before: number | null = null) =>
    rpc<Awaited<ReturnType<typeof homepageHistory>>>("anya_homepage_history", before);
  const version = (revision: number) => rpc<PortfolioRecord>("anya_homepage_history_version", revision);
  const pdf = (current: Homepage, asset: string | null, contact: unknown, user = editor) => rpc<Homepage>("anya_homepage_resume",
    current.draft.revision, current.published.revision, contact === null ? null : JSON.stringify(contact), asset, user);
  const inspect = (kind: string, id: string) => rpc<Upload[]>("anya_inspect_uploads", kind, 0, id);
  async function live() {
    return (await db.query<PortfolioRecord>("select document, revision, updated_at from public.anya_portfolio_content where id")).rows[0]!;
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
      insert into auth.users values ('${editor}'), ('${outsider}');
    `);
    const migrations = new URL("../supabase/migrations/", import.meta.url);
    for (const filename of (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort()) {
      await db.exec(await readFile(new URL(filename, migrations), "utf8"));
    }
    await db.exec(await readFile(new URL("fixtures/cms-membership.sql", import.meta.url), "utf8"));
    await db.exec(`
      insert into private.anya_portfolio_editors values ('${outsider}');
      insert into private.cms_memberships values ('anya', '${editor}', 'active');
      insert into public.anya_portfolio_assets(id, status, width, height, sha256, created_by, created_at)
        values ('${image}', 'ready', 10, 10, '${"a".repeat(64)}', '${editor}', now() - interval '1 day');
      insert into public.anya_work_assets(id, kind, storage_key, sha256, size, content_type, created_by)
        select id, 'pdf', 'work/resumes/' || id || '.pdf', '${"b".repeat(64)}', 100, 'application/pdf', person
        from (values ('${pasted}'::uuid, '${editor}'::uuid), ('${firstPdf}', '${editor}'), ('${replacement}', '${editor}'),
          ('${otherPdf}', '${outsider}'), ('${retired}', '${editor}')) as files(id, person);
    `);

    ({ catalogueRevision } = await rpc<{ catalogueRevision: string }>("anya_work_review_snapshot"));
    await role("anon");
    assert.equal((await live()).revision, 0);
    await assert.rejects(get(), denied);
    await assert.rejects(history(), denied);
    await assert.rejects(version(0), denied);
    await assert.rejects(rpc("anya_homepage_catalogue_revision"), denied);
    await role("authenticated", outsider);
    await assert.rejects(get(), denied);
    await assert.rejects(history(), denied);
    await assert.rejects(version(0), denied);
    await assert.rejects(save(0, biography("Cannot write")), denied);
    await assert.rejects(restore(0, 0), denied);
    await assert.rejects(publish(0, 0), denied);
    await assert.rejects(rpc("anya_homepage_catalogue_revision"), denied);

    await asEditor();
    assert.equal(await rpc("anya_homepage_catalogue_revision"), catalogueRevision);
    const legacyBio = biography("Latest live biography before the new editor opens.");
    await assert.rejects(rpc("anya_publish_portfolio", JSON.stringify(legacyBio), 0), conflict);
    await db.exec("reset role");
    await db.query("update public.anya_portfolio_content set document = $1, revision = 1 where id", [legacyBio]);
    await asEditor();
    const seeded = await get();
    assert.equal(seeded.draft.revision, 0);
    assert.equal(seeded.published.revision, 1);
    assert.deepEqual(seeded.draft.document, seeded.published.document);
    assert.deepEqual(seeded.draft.document.segments, legacyBio.segments);
    await assert.rejects(pdf(seeded, firstPdf, defaultContact), denied);
    assert.deepEqual((await history()).versions.map(item => item.revision), [0]);

    const withMissingWords = { ...defaultContact, message: "Still drafting the Contact paragraph." };
    const privateMedia: PortfolioDocument = {
      ...biography("Private first version"), contact: withMissingWords,
      segments: [{ text: "Private file link", linkId: "file" }],
      links: [{
        id: "file", href: `https://anya.example.test/api/admin/publishing/uploads/${pasted.replaceAll("-", "%252d")}/pdf`,
        title: "Private file link", summary: "", imageAlt: "Private draft image",
        image: { kind: "upload", id: image },
      }],
      contactStills: [image],
    };
    const oversized = { ...privateMedia, links: privateMedia.links.map(link => ({
      ...link, href: `https://example.com/${"é".repeat(350)}`,
    })) };
    await assert.rejects(save(0, oversized), { code: "22023", message: "Invalid serialized link address" });
    const saved = await save(0, privateMedia);
    assert.equal(saved.draft.revision, 1);
    assert.equal(saved.published.revision, 1);
    assert.deepEqual(saved.published.document, seeded.published.document);
    await assert.rejects(save(0, biography("Another tab")), conflict);
    await assert.rejects(restore(0, 0), conflict);
    await assert.rejects(publish(0, 1), conflict);
    await assert.rejects(publish(1, 0), conflict);
    await assert.rejects(publish(1, 1), { code: "22023", message: "Image not published" });
    await assert.rejects(rpc("anya_publish_portfolio", JSON.stringify(biography("Legacy overwrites")), 1), conflict);
    assert.deepEqual((await live()).document.segments, legacyBio.segments);

    const clean = await restore(1, 0);
    assert.equal(clean.draft.revision, 2);
    assert.deepEqual(clean.draft.document, seeded.draft.document);
    assert.deepEqual((await history()).versions.map(item => item.revision), [2, 1, 0]);
    await assert.rejects(restore(2, 99), { code: "P0002" });
    await asServer();
    for (const [kind, id] of [["pdf", pasted], ["homepage", image]]) {
      const [upload] = await inspect(kind!, id!);
      assert.equal(upload?.blocked, "Used by a saved homepage revision");
      await assert.rejects(rpc("anya_reserve_removal", kind, id, upload!.createdAt, "{}"), { code: "PT409" });
    }
    const [unused] = await inspect("pdf", retired);
    await rpc("anya_reserve_removal", "pdf", retired, unused!.createdAt,
      JSON.stringify({ scope: "fixture", files: [{ hash: "b".repeat(64) }] }));
    await assert.rejects(rpc("anya_work_replace_resume", firstPdf), conflict);
    await assert.rejects(db.exec("delete from public.anya_work_resume"), denied);
    await asEditor();
    await assert.rejects(save(2, {
      ...privateMedia, links: [{ ...privateMedia.links[0]!, href: `https://anya.example.test/${retired.replaceAll("-", "%2D")}` }],
    }), { code: "22023", message: "Unknown asset" });
    const privateBio = biography("A private rewrite kept out of Contact and résumé publication.");
    const nextSlots = [{ label: "", slug: "missing-project" }, { label: "", slug: null }, { label: "", slug: null }];
    const pending = await save(2, { ...privateBio, contact: withMissingWords, caseStudies: nextSlots });
    await assert.rejects(publish(3, 1), { code: "23503" });
    const validContact = { ...defaultContact, message: "Check my résumé, email or LinkedIn." };
    const pendingWithoutSlots = await save(3, { ...pending.draft.document, caseStudies: clean.draft.document.caseStudies });
    await assert.rejects(publish(4, 1), { code: "23514" });
    const pendingBeforePdf = await save(4, { ...pendingWithoutSlots.draft.document, caseStudies: nextSlots });

    await asServer();
    await assert.rejects(pdf(pendingBeforePdf, firstPdf, validContact, outsider), denied);
    await assert.rejects(pdf(pendingBeforePdf, otherPdf, validContact), { code: "22023" });
    await assert.rejects(pdf(pendingBeforePdf, firstPdf, { ...defaultContact, message: "Email or LinkedIn." }), { code: "23514" });
    assert.equal(await rpc<boolean>("anya_work_has_resume"), false);
    const first = await pdf(pendingBeforePdf, firstPdf, validContact);
    assert.equal(first.hasResume, true);
    assert.equal(first.published.revision, 2);
    assert.deepEqual(first.published.document.segments, legacyBio.segments);
    assert.deepEqual(first.published.document.contact, validContact);
    assert.deepEqual(first.published.document.caseStudies, clean.published.document.caseStudies);
    assert.deepEqual(first.draft.document.segments, privateBio.segments);
    assert.deepEqual(first.draft.document.contact, validContact);
    assert.deepEqual(first.draft.document.caseStudies, nextSlots);
    const [currentPdf] = await inspect("pdf", firstPdf);
    assert.equal(currentPdf?.blocked, "Current résumé");
    await assert.rejects(pdf(pendingBeforePdf, replacement, null), conflict);

    const replace = await pdf(first, replacement, { message: "Never used for independent replacement." });
    assert.equal(replace.published.revision, 3);
    assert.deepEqual(replace.published.document, first.published.document);
    assert.deepEqual(replace.draft.document, first.draft.document);
    await assert.rejects(pdf(replace, null, withMissingWords), { code: "23514" });
    assert.equal(await rpc<boolean>("anya_work_has_resume"), true);
    const withdrawn = await pdf(replace, null, defaultContact);
    assert.equal(withdrawn.hasResume, false);
    assert.equal(withdrawn.published.revision, 4);
    assert.deepEqual(withdrawn.published.document.contact, defaultContact);
    assert.deepEqual(withdrawn.published.document.segments, legacyBio.segments);
    assert.deepEqual(withdrawn.draft.document.segments, privateBio.segments);
    assert.equal((await inspect("pdf", replacement))[0]?.id, replacement);

    await asEditor();
    const cleared = await save(withdrawn.draft.revision, { ...withdrawn.draft.document, caseStudies: clean.draft.document.caseStudies });
    const published = await publish(cleared.draft.revision, cleared.published.revision);
    assert.deepEqual(published.published.document, cleared.draft.document);
    await assert.rejects(rpc("anya_publish_portfolio", JSON.stringify(legacyBio), published.published.revision), conflict);
    await rpc("anya_publish_portfolio", JSON.stringify(published.published.document), published.published.revision);
    await assert.rejects(save(published.draft.revision, privateBio), conflict);
    const legacy = await get();
    assert.deepEqual(legacy.published.document, legacy.draft.document);
    assert.deepEqual(legacy.draft.document.segments, privateBio.segments);
    assert.deepEqual(legacy.draft.document.contact, defaultContact);

    const member = {
      async rpc(name: string, args: Record<string, unknown> = {}) {
        try { return { data: await rpc(name, ...Object.values(args)), error: null }; }
        catch (error) { return { data: null, error }; }
      },
    } as unknown as SupabaseClient;
    const flags = process.env;
    try {
      process.env = { ...flags, CMS_ENABLED: "true", ANYA_PUBLISHING_ENABLED: "false", SUPABASE_SERVICE_ROLE_KEY: "" };
      const earlier = await reviewHomepage(member, "https://anya.example.test");
      const next = await saveHomepage(member, earlier.revision, { ...legacy.draft.document, segments: [{ text: "CMS only" }] });
      await assert.rejects(publishHomepage(member, earlier, earlier.catalogueRevision), { status: 409 });
      await assert.rejects(restoreHomepage(member, earlier.revision, 0), { status: 409 });
      await assert.rejects(restoreHomepage(member, next.draft.revision, 9999), { status: 404 });
      assert.deepEqual(await homepageHistoryVersion(member, next.draft.revision), next.draft);
      await role("authenticated", outsider);
      await assert.rejects(homepageHistory(member, null), { status: 403 });
      await assert.rejects(restoreHomepage(member, next.draft.revision, 0), { status: 403 });
      await asEditor();
      assert.deepEqual(await readHomepage(member), next);
      const review = await reviewHomepage(member, "https://anya.example.test");
      assert.equal(review.catalogueRevision, catalogueRevision);
      await assert.rejects(publishHomepage(member, review, null), { status: 400 });
      await assert.rejects(publishHomepage(member, review, "9999"), { status: 412 });
      assert.deepEqual((await live()).document.segments, privateBio.segments);
      await publishHomepage(member, review, review.catalogueRevision);
      assert.deepEqual((await live()).document.segments, next.draft.document.segments);
    } finally {
      process.env = flags;
    }
    const latest = await save((await get()).draft.revision, privateBio);
    await db.exec("reset role; update public.anya_portfolio_content set revision = revision + 1 where id");
    await asEditor();
    await assert.rejects(publish(latest.draft.revision, latest.published.revision + 1), conflict);
    const publicAfterConflict = (await get()).published;
    assert.deepEqual(publicAfterConflict.document.segments, [{ text: "CMS only" }]);

    await db.exec("reset role");
    const firstOlder = latest.draft.revision + 1;
    const last = firstOlder + 22;
    const broken = firstOlder + 5;
    await db.query(`
      insert into private.anya_homepage_history(revision, document, base_published_revision, updated_at)
      select revision, case when revision = $3 then $4::jsonb || '{"contact": false}'::jsonb else $4::jsonb end,
        $5, '2026-12-27T12:00:00Z'
      from generate_series($1::integer, $2::integer) revision
    `, [firstOlder, last, broken, privateBio, publicAfterConflict.revision]);
    await asEditor();
    const firstPage = await homepageHistory(member, null);
    assert.deepEqual(firstPage.versions.map(item => item.revision), Array.from({ length: 20 }, (_, i) => last - i));
    assert.ok(firstPage.versions.every(item => !("document" in item)));
    assert.equal(firstPage.nextBefore, last - 19);
    const secondPage = await homepageHistory(member, firstPage.nextBefore);
    assert.deepEqual(secondPage.versions.slice(0, 3).map(item => item.revision), [firstOlder + 2, firstOlder + 1, firstOlder]);
    assert.equal(secondPage.nextBefore, null);
    await assert.rejects(homepageHistoryVersion(member, broken), { status: 422 });
    await assert.rejects(restoreHomepage(member, last, broken), { status: 422 });
    await assert.rejects(restore(last, broken), { code: "22023", message: "Invalid contact details" });
    assert.equal((await get()).draft.revision, last);
    assert.deepEqual((await homepageHistoryVersion(member, 0)).document, seeded.draft.document);
    const restored = await restoreHomepage(member, last, 0);
    assert.equal(restored.draft.revision, last + 1);
    assert.deepEqual(restored.draft.document, seeded.draft.document);
    assert.deepEqual(restored.published, publicAfterConflict);
    await asServer();
    await assert.rejects(history(), denied);
    await assert.rejects(version(0), denied);
    await role("anon");
    assert.equal(await rpc<boolean>("anya_work_has_resume"), false);
    assert.deepEqual((await live()).document.segments, [{ text: "CMS only" }]);
    await assert.rejects(history(), denied);
  } finally {
    await db.close();
  }
});
