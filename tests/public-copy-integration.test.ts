import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { invalidatePublicPortfolioCopy, loadPortfolio, loadPublicPortfolio } from "../src/lib/cms/backend.server";
import { defaultDocument } from "../src/lib/cms/default-content";
import { defaultContact } from "../src/lib/cms/contact";
import { hasAvailableResume } from "../src/lib/publishing/resume.server";
import { PortfolioOutage } from "../src/lib/cms/public-copy.server";
import { DEFAULT_CATEGORIES } from "../src/lib/publishing/content";
import { hasPublishedResume, loadCaseStudies, loadPublishedPost, loadWorkIndex } from "../src/lib/publishing/public.server";

function anonymousBackend(t: TestContext, respond: (url: URL) => Response) {
  const values = {
    CMS_ENABLED: "true", ANYA_PUBLISHING_ENABLED: "true", ANYA_DEV_PUBLISHED_WORKS: "false",
    SUPABASE_URL: "https://fixture.example.test", SUPABASE_ANON_KEY: "fixture-anon",
    SUPABASE_SERVICE_ROLE_KEY: "must-not-be-used",
  };
  const before = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  const originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  });
  Object.assign(process.env, values);
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    assert.equal(url.origin, values.SUPABASE_URL);
    const headers = new Headers(init?.headers);
    assert.equal(headers.get("authorization"), "Bearer fixture-anon");
    assert.equal(headers.get("cookie"), null);
    return respond(url);
  };
}

test("published articles and selected work remain available before and after the project_details migration", async t => {
  const post = {
    slug: "published-work", title: "Published work", category_id: DEFAULT_CATEGORIES[0].id,
    blocks: [{ type: "paragraph", text: "First sentence. Second sentence." }],
  };
  const slots = [{ label: "Film", slug: "withdrawn" }, { label: "Film", slug: post.slug }];
  const fields = "slug,title,category_id,blocks";
  const withDetails = `${fields},project_details`;
  const details = { role: "Director", homepageExcerpt: "Published excerpt." };
  let migrated = false;
  const reads: [string | null, string | null][] = [];
  anonymousBackend(t, url => {
    if (url.pathname === "/rest/v1/anya_work_categories") return Response.json(DEFAULT_CATEGORIES[0]);
    assert.equal(url.pathname, "/rest/v1/anya_work_published_posts");
    const select = url.searchParams.get("select");
    const slug = url.searchParams.get("slug");
    reads.push([slug, select]);
    if (select === withDetails && !migrated) return Response.json({
      code: "42703", message: "column anya_work_published_posts.project_details does not exist",
    }, { status: 400 });
    const row = select === withDetails ? { ...post, project_details: details } : post;
    return Response.json(slug === "eq.withdrawn" ? [] : [row]);
  });
  await t.test("articles retain the published story without credits", async () => {
    const article = await loadPublishedPost(post.slug);
    assert.deepEqual(article?.blocks, post.blocks);
    assert.deepEqual(article?.projectDetails, {});
    assert.equal(await loadPublishedPost("withdrawn"), null);
  });
  await t.test("selected work omits withdrawn slots and uses the first sentence", async () => {
    const stories = await loadCaseStudies(slots, null);
    assert.deepEqual(stories.map(story => [story.slug, story.summary]), [["published-work", "First sentence."]]);
  });
  assert.deepEqual(reads, ["eq.published-work", "eq.withdrawn", "in.(withdrawn,published-work)"]
    .flatMap(filter => [[filter, withDetails], [filter, fields]]));
  migrated = true;
  assert.deepEqual((await loadPublishedPost(post.slug))?.projectDetails, details);
  assert.equal((await loadCaseStudies(slots, null))[0]?.summary, "Published excerpt.");
});

for (const failure of [
  { status: 400, code: "42703", message: "column anya_work_published_posts.blocks does not exist" },
  { status: 403, code: "42501", message: "permission denied for column project_details" },
]) {
  test(`public readers do not retry "${failure.message}"`, async t => {
    let reads = 0;
    anonymousBackend(t, () => {
      reads++;
      return Response.json({ code: failure.code, message: failure.message }, { status: failure.status });
    });
    await assert.rejects(loadPublishedPost("published-work"), { status: 503 });
    await assert.rejects(loadCaseStudies([{ label: "Film", slug: "published-work" }], null), { status: 503 });
    assert.equal(reads, 2);
  });
}

test("anonymous outage fallback is public-only; editor, withdrawn works and résumé remain live-only", async t => {
  const record = { document: structuredClone(defaultDocument), revision: 7, updated_at: null };
  let state: "published" | "outage" | "transport" | "interrupted" | "withdrawn" | "forbidden" | "malformed" | "invalid-json" = "published";
  let requests = 0;
  invalidatePublicPortfolioCopy();
  anonymousBackend(t, url => {
    requests++;
    if (state === "outage") return Response.json({ message: "Backend unavailable" }, { status: 502 });
    if (state === "transport") throw new DOMException("Fixture request timed out", "AbortError");
    if (state === "interrupted") return new Response(new ReadableStream({
      start(controller) { controller.error(new TypeError("Connection closed")); },
    }));
    if (state === "forbidden") return Response.json({ code: "42501", message: "Permission denied" }, { status: 403 });
    if (url.pathname === "/rest/v1/anya_portfolio_content") {
      if (state === "withdrawn") return Response.json({ code: "PGRST116", message: "No row" }, { status: 406 });
      if (state === "invalid-json") return new Response("not JSON", { headers: { "Content-Type": "application/json" } });
      return Response.json(state === "malformed" ? { ...record, document: {} } : record);
    }
    if (url.pathname === "/rest/v1/anya_work_categories") {
      return Response.json(url.searchParams.has("id") ? DEFAULT_CATEGORIES[0] : DEFAULT_CATEGORIES);
    }
    if (url.pathname === "/rest/v1/anya_work_published_posts") {
      return Response.json(state === "withdrawn" ? [] : [{
        slug: "published-work", title: "Withdrawable title", category_id: DEFAULT_CATEGORIES[0]!.id,
        blocks: [{ type: "paragraph", text: "Withdrawable article, never cached." }],
      }]);
    }
    if (url.pathname === "/rest/v1/rpc/anya_work_has_resume") return Response.json(state !== "withdrawn");
    if (url.pathname === "/rest/v1/rpc/anya_live_resume") return Response.json(null);
    throw new Error(`Unexpected fixture path: ${url.pathname}`);
  });
  try {
    const legacy = await loadPublicPortfolio();
    assert.equal(legacy.revision, 7);
    assert.deepEqual(legacy.document.contact, defaultContact);
    assert.equal((await loadPublishedPost("published-work"))?.title, "Withdrawable title");
    assert.equal(await hasPublishedResume(), true);
    state = "outage";
    const stale = await loadPublicPortfolio();
    assert.deepEqual(stale.document.links, []);
    assert.equal(stale.document.contact, undefined);
    await assert.rejects(loadPortfolio(), PortfolioOutage, "admin's live reader must not use the public snapshot");
    await assert.rejects(loadPublishedPost("published-work"));
    await assert.rejects(loadWorkIndex());
    await assert.rejects(hasPublishedResume());
    await assert.rejects(loadCaseStudies([{ label: "Film", slug: "published-work" }], null));
    state = "transport";
    assert.deepEqual((await loadPublicPortfolio()).document.links, []);
    await assert.rejects(loadPortfolio(), PortfolioOutage);
    state = "interrupted";
    assert.deepEqual((await loadPublicPortfolio()).document.links, []);
    await assert.rejects(loadPortfolio(), PortfolioOutage);

    state = "withdrawn";
    assert.equal(await loadPublishedPost("published-work"), null);
    assert.equal(await hasPublishedResume(), false);
    assert.equal(await hasAvailableResume(), false);
    assert.ok((await loadWorkIndex()).categories.every(category => !category.posts.length));
    await assert.rejects(loadPublicPortfolio(), error => !(error instanceof PortfolioOutage));
    state = "outage";
    await assert.rejects(loadPublicPortfolio(), PortfolioOutage, "missing public content must evict old prose");

    for (const failure of ["forbidden", "malformed", "invalid-json"] as const) {
      state = "published";
      await loadPublicPortfolio();
      state = failure;
      await assert.rejects(loadPublicPortfolio(), error => !(error instanceof PortfolioOutage));
      state = "outage";
      await assert.rejects(loadPublicPortfolio(), PortfolioOutage);
    }
    state = "published";
    await loadPublicPortfolio();
    process.env.SUPABASE_ANON_KEY = "changed-key";
    state = "outage";
    globalThis.fetch = async () => Response.json({ message: "Unavailable" }, { status: 502 });
    await assert.rejects(loadPublicPortfolio(), PortfolioOutage);
    process.env.CMS_ENABLED = "false";
    const count = requests;
    assert.deepEqual((await loadPublicPortfolio()).document, { ...defaultDocument, contact: defaultContact });
    assert.equal(requests, count, "disabled CMS remains backend-free");
  } finally {
    invalidatePublicPortfolioCopy();
  }
});
