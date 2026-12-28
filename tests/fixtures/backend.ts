// Loopback-only Supabase-shaped fixture. Never imported by application code.
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { isDeepStrictEqual } from "node:util";
import { defaultDocument } from "../../src/lib/cms/default-content";
import { defaultContact, missingContactLinks } from "../../src/lib/cms/contact";
import { caseStudyLabels, parseDocument, type PortfolioDocument, type PortfolioRecord } from "../../src/lib/cms/content";
import { DEFAULT_CATEGORIES } from "../../src/lib/publishing/content";
import type { Asset } from "../../src/lib/dextery-media/dextery-media";
import { resumePdf } from "./resume";

const seeded = parseDocument({
  ...defaultDocument,
  caseStudies: caseStudyLabels.map((label, i) => ({ label, slug: ["broadcast", "screen-test", "audience-stories"][i] })),
});
let document = structuredClone(seeded);
let revision = 0;
let publishedAt = new Date().toISOString();
let homepageHistory: PortfolioRecord[] = [];
let homepageBase: number | undefined;
let failResumeUpload = false;
let failPublish = false;
let failWorkIndex = false;
let failProject = false;
let failSelectedWork = false;
let portfolioRead: "live" | "outage" | "denied" = "live";
let hasResume = false;
let resumeRead = "verified";
let resumeHeads = 0, resumeGets = 0;
const resumeId = "00000000-0000-4000-8000-000000000302";
const resumeKey = `work/resumes/${resumeId}.pdf`;
let activeResume = resumeId;
const privateFiles = new Map<string, Buffer>([[resumeKey, resumePdf]]);
const pdfAssets = new Map<string, Record<string, unknown>>();
let publishedAssets: string[] = [];
let withdrawn: string[] = [];
let catalogueRevision = 0;
let sharedMembership: boolean | null = false;
let sharedChecks = 0;
const port = Number(process.env.ANYA_E2E_BACKEND_PORT ?? 54329);
const backend = `http://127.0.0.1:${port}`;
const sample = {
  slug: "screen-test", title: "Screen test", category_id: DEFAULT_CATEGORIES[0]!.id,
  blocks: [{type: "heading", text: "Production notes"}, {type: "paragraph", text: "Read the credits.", links: [{start: 9, end: 16, href: "https://example.test/credits"}]}],
};
const secondSample = {
  slug: "audience-stories",
  title: "Audience stories from the first rehearsal through the final curtain and everything in between",
  category_id: DEFAULT_CATEGORIES[1]!.id,
  blocks: [
    {type: "video", videoId: "audience", playbackUrl: `${backend}/audience.m3u8`, posterUrl: `${backend}/poster.png?audience`},
    {type: "paragraph", text: "A second published project with a long title."},
  ],
};
const broadcast = {
  slug: "broadcast", title: "Campus broadcast", category_id: DEFAULT_CATEGORIES[2].id,
  blocks: [
    {type: "video", videoId: "broadcast", playbackUrl: `${backend}/film.m3u8`, posterUrl: `${backend}/poster.png`},
    {type: "heading", text: "Behind the camera"},
    {type: "paragraph", text: "Our crew followed the story across campus. ".repeat(65) + "Closing credits."},
  ],
};
const publishedPosts = [sample, secondSample, broadcast];
let landscape = false;
let details = {};
let openingBlocks: unknown[] | undefined;
let extraCategory = false;
let longIndex = false;
const fourth = { id: "00000000-0000-4000-8000-000000000104", name: "Field notes" };
function catalogue() {
  const posts = landscape ? [
    // Exercise the existing presentation crop and poster override by upload ID.
    { ...sample, blocks: [{ ...broadcast.blocks[0], videoId: "992d9444-d7ca-46c8-8469-2fe2d863c161" }, ...sample.blocks] },
    { ...secondSample, blocks: [{ ...secondSample.blocks[0], posterUrl: `${backend}/poster.png?wide` }, ...secondSample.blocks.slice(1)] },
    broadcast,
  ] : publishedPosts;
  const catalogue = posts.map(post => post.slug === "broadcast"
    ? { ...post, blocks: openingBlocks ?? post.blocks, project_details: details } : post);
  if (longIndex) return [...catalogue, ...Array.from({length:22}, (_, i) => ({
    ...broadcast, slug:`film-${i}`, title:`Film ${i}`,
  }))];
  return extraCategory ? [...catalogue, { ...sample, slug: "extra", category_id: fourth.id, title: "Unbroken".repeat(18) }] : catalogue;
}
const liveCatalogue = () => catalogue().filter(post => !withdrawn.includes(post.slug));
const editor = "00000000-0000-4000-8000-000000000001";
const outsider = "00000000-0000-4000-8000-000000000002";
const sharedFilm: Asset = {
  id: "00000000-0000-4000-8000-000000000480", project: "anya", kind: "video",
  filename: "Existing film.mov", contentType: "video/quicktime", size: 25, partSize: 100, status: "ready",
};
let sharedImage: Asset | undefined;
let sharedCreations = 0, sharedRetries = 0;
const token = (id: string) => [
  Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url"),
  Buffer.from(JSON.stringify({ sub: id, role: "authenticated", aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url"),
  "local-test-signature",
].join(".");

function homepageDocument(document: PortfolioDocument): PortfolioDocument {
  return { contact: defaultContact, contactStills: [], ...document };
}

function homepageView() {
  return {
    draft: homepageHistory[0],
    published: { document: homepageDocument(document), revision, updated_at: publishedAt },
    hasResume,
  };
}

function keepHomepageDraft(next: PortfolioDocument) {
  homepageHistory.unshift({
    document: structuredClone(next), revision: (homepageHistory[0]?.revision ?? -1) + 1,
    updated_at: new Date().toISOString(),
  });
}

createServer(async (request, response) => {
  response.setHeader("Content-Type", "application/json");
  const url = new URL(request.url || "/", backend);
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  const requestBytes = Buffer.concat(chunks);
  const isPrivateFile = url.pathname.startsWith("/local-test-private/");
  const body = chunks.length && !isPrivateFile ? JSON.parse(requestBytes.toString()) : {};
  const authorization = request.headers.authorization || "";
  let userId: string | undefined;
  try { userId = JSON.parse(Buffer.from(authorization.split(".")[1] || "", "base64url").toString()).sub; } catch { /* no test session */ }
  const user = (id: string) => ({ id, email: id === editor ? "anya@example.test" : "other@example.test", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() });
  const send = (status: number, value: unknown) => { response.statusCode = status; response.end(JSON.stringify(value)); };
  if (url.pathname === "/health") return send(200, {});
  if (url.pathname === "/poster.png") {
    response.setHeader("Content-Type", "image/png");
    // A 4:3 still alongside a 16:9 broadcast, so fixed-height previews fail.
    const poster = url.searchParams.has("audience")
      ? "iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEElEQVQImWNoCcmFIwacHAAqXA89si4lTwAAAABJRU5ErkJggg=="
      : "iVBORw0KGgoAAAANSUhEUgAAABAAAAAJCAIAAAC0SDtlAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAFUlEQVQYlWNoCcklCTGMaggZDKEEAI4EttFiYy7YAAAAAElFTkSuQmCC";
    return response.end(Buffer.from(poster, "base64"));
  }
  if (url.pathname === "/__reset") {
    document = structuredClone(seeded); revision = 0; failPublish = false; failWorkIndex = false;
    publishedAt = new Date().toISOString();
    homepageHistory = [];
    homepageBase = undefined;
    failProject = failSelectedWork = false;
    portfolioRead = "live";
    hasResume = false;
    resumeRead = "verified";
    resumeHeads = resumeGets = 0;
    activeResume = resumeId;
    failResumeUpload = false;
    privateFiles.clear(); privateFiles.set(resumeKey, resumePdf);
    pdfAssets.clear();
    publishedAssets = [];
    withdrawn = [];
    catalogueRevision = 0;
    landscape = extraCategory = longIndex = false;
    details = {};
    openingBlocks = undefined;
    sharedMembership = false; sharedChecks = 0;
    sharedImage = undefined; sharedCreations = sharedRetries = 0;
    sample.title = "Screen test";
    return send(200, {});
  }
  if (url.pathname === "/__state") {
    const previousCatalogue = JSON.stringify(liveCatalogue());
    const previousExtraCategory = extraCategory;
    if (typeof body.homepageHistoryCount === "number" && homepageHistory[0]) {
      for (let i = 1; i <= body.homepageHistoryCount; i++) {
        keepHomepageDraft({ ...homepageHistory[0].document, segments: [{ text: `Private homepage revision ${i}.` }], links: [] });
      }
    }
    const unreadable = homepageHistory.find(item => item.revision === body.unreadableHomepageRevision);
    if (unreadable) unreadable.document.segments = [];
    if (body.bumpRevision) revision++;
    if (typeof body.failPublish === "boolean") failPublish = body.failPublish;
    if (typeof body.failResumeUpload === "boolean") failResumeUpload = body.failResumeUpload;
    if (typeof body.failWorkIndex === "boolean") failWorkIndex = body.failWorkIndex;
    if (typeof body.failProject === "boolean") failProject = body.failProject;
    if (typeof body.failSelectedWork === "boolean") failSelectedWork = body.failSelectedWork;
    if (["live", "outage", "denied"].includes(body.portfolioRead)) portfolioRead = body.portfolioRead;
    if (typeof body.contactMessage === "string") {
      document = parseDocument({ ...document, contact: { ...defaultContact, message: body.contactMessage } });
    }
    if (typeof body.hasResume === "boolean") hasResume = body.hasResume;
    if (["verified", "missing", "corrupt", "withdraw", "withdraw-corrupt"].includes(body.resumeRead)) resumeRead = body.resumeRead;
    if (Array.isArray(body.publishedAssets)) publishedAssets = body.publishedAssets;
    if (Array.isArray(body.legacyStills)) document = parseDocument({ ...document, contactStills: body.legacyStills });
    if (Array.isArray(body.withdrawn)) withdrawn = body.withdrawn;
    if (typeof body.publishedTitle === "string") sample.title = body.publishedTitle;
    if (typeof body.landscape === "boolean") landscape = body.landscape;
    if (body.projectDetails) details = body.projectDetails;
    if (Array.isArray(body.openingBlocks)) openingBlocks = body.openingBlocks;
    if (typeof body.extraCategory === "boolean") extraCategory = body.extraCategory;
    if (typeof body.longIndex === "boolean") longIndex = body.longIndex;
    if (Array.isArray(body.selections)) {
      document = parseDocument({ ...document, caseStudies: caseStudyLabels.map((label, i) => ({
        label: body.labels?.[i] ?? label, slug: body.selections[i] ?? null,
      })) });
    }
    if (body.sharedMembership === null || typeof body.sharedMembership === "boolean") sharedMembership = body.sharedMembership;
    if (previousCatalogue !== JSON.stringify(liveCatalogue()) || previousExtraCategory !== extraCategory) catalogueRevision++;
    return send(200, { document, revision, hasResume, sharedChecks, sharedCreations, sharedRetries, resumeHeads, resumeGets });
  }
  if (url.pathname === "/auth/v1/token") {
    if (body.password !== "test-password") return send(400, { error_code: "invalid_credentials", msg: "Invalid credentials" });
    const id = body.email === "anya@example.test" ? editor : outsider;
    return send(200, { access_token: token(id), refresh_token: `local-test-${id}`, expires_in: 3600, token_type: "bearer", user: user(id) });
  }
  if (url.pathname === "/auth/v1/user") return userId ? send(200, user(userId)) : send(401, { msg: "No session" });
  if (url.pathname === "/auth/v1/logout") { response.statusCode = 204; return response.end(); }
  if (url.pathname === "/rest/v1/rpc/anya_is_editor") return send(200, userId === editor);
  if (url.pathname === "/rest/v1/rpc/cms_has_access") {
    if (!userId || body.p_project !== "anya" || request.headers.apikey !== "local-test-anon") return send(403, {});
    sharedChecks++;
    return sharedMembership === null ? send(503, { error: "Synthetic unavailable membership" }) : send(200, sharedMembership);
  }
  if (url.pathname === "/rest/v1/anya_portfolio_content") {
    if (portfolioRead === "outage") {
      response.setHeader("Retry-After", "0");
      return send(503, { code:"fixture_unavailable" });
    }
    if (portfolioRead === "denied") return send(403, { code:"42501" });
    return send(200, { document, revision, updated_at: publishedAt });
  }
  if (url.pathname === "/rest/v1/anya_portfolio_assets" && request.method === "GET") {
    if (authorization !== "Bearer local-test-service") return send(403, {});
    const ids = url.searchParams.get("id")?.slice(4, -1).split(",") ?? [];
    return send(200, publishedAssets.filter(id => ids.includes(id)).map(id => ({id, status:"published"})));
  }
  if (url.pathname === "/rest/v1/anya_work_categories") {
    const id = url.searchParams.get("id");
    const categories = extraCategory ? [...DEFAULT_CATEGORIES, fourth] : DEFAULT_CATEGORIES;
    return send(200, id ? categories.find((category) => `eq.${category.id}` === id) : categories);
  }
  if (url.pathname === "/rest/v1/rpc/anya_work_review_snapshot") {
    if (authorization !== "Bearer local-test-service") return send(403, { code: "42501" });
    if (failWorkIndex || failSelectedWork || portfolioRead !== "live") {
      response.setHeader("Retry-After", "0");
      return send(503, { code: "fixture_unavailable" });
    }
    const categories = extraCategory ? [...DEFAULT_CATEGORIES, fourth] : DEFAULT_CATEGORIES;
    const posts = liveCatalogue();
    const slugs: (string | null)[] = body.p_slugs ?? document.caseStudies?.map(slot => slot.slug) ?? [];
    return send(200, {
      publishedRevision: revision, catalogueRevision: String(catalogueRevision), document,
      index: { categories: categories.map(category => ({ ...category,
        posts: posts.filter(post => post.category_id === category.id).map(({ slug, title }) => ({ slug, title })),
      })) },
      selected: posts.filter(post => slugs.includes(post.slug)),
    });
  }
  if (url.pathname === "/rest/v1/rpc/anya_work_has_resume") return send(200, hasResume);
  if (url.pathname === "/rest/v1/rpc/anya_live_resume") {
    if (authorization !== "Bearer local-test-anon") return send(403, {});
    return send(200, hasResume ? {id: activeResume, revision, size: privateFiles.get(`work/resumes/${activeResume}.pdf`)?.length} : null);
  }
  if (url.pathname === "/rest/v1/anya_work_resume") {
    if (authorization !== "Bearer local-test-service") return send(403, {});
    return send(200, hasResume ? [{ asset_id: activeResume }] : []);
  }
  if (url.pathname === "/rest/v1/anya_work_assets") {
    if (authorization !== "Bearer local-test-service") return send(403, {});
    if (url.searchParams.get("select") === "id,width,height" && url.searchParams.get("kind") === "eq.image") {
      const portrait = "00000000-0000-4000-8000-000000000002";
      return send(200, url.searchParams.get("id")?.includes(portrait) ? [{ id: portrait, width: 512, height: 1024 }] : []);
    }
    if (request.method === "POST" && body.kind === "pdf" && privateFiles.has(body.storage_key) && body.created_by === editor) {
      pdfAssets.set(body.id, body);
      return send(201, {});
    }
    const id = url.searchParams.get("id")?.slice(3);
    const asset = id === resumeId ? {
      id: resumeId, kind: "pdf", storage_key: resumeKey, size: resumePdf.length, content_type: "application/pdf",
      sha256: createHash("sha256").update(resumePdf).digest("hex"),
    } : id ? pdfAssets.get(id) : undefined;
    if (request.method === "GET") return send(200, asset ? [asset] : []);
  }
  if (isPrivateFile) {
    if (!authorization.startsWith("AWS4-HMAC-SHA256 Credential=local-test/")) return send(403, {});
    if (request.method === "HEAD") resumeHeads++; else if (request.method === "GET") resumeGets++;
    if (resumeRead === "missing") return send(404, {});
    const key = url.pathname.slice("/local-test-private/".length);
    if (request.method === "PUT" && /^work\/resumes\/[0-9a-f-]+\.pdf$/.test(key)) {
      if (failResumeUpload) return send(403, { error: "Synthetic upload failure" });
      privateFiles.set(key, requestBytes);
      return response.end();
    }
    const file = privateFiles.get(key);
    if (!file || !["HEAD", "GET"].includes(request.method ?? "")) return send(404, {});
    response.setHeader("Content-Type", "application/pdf");
    response.setHeader("Content-Length", file.length);
    if (request.method === "HEAD") return response.end();
    if (resumeRead.startsWith("withdraw")) hasResume = false;
    return response.end(resumeRead.endsWith("corrupt") ? Buffer.alloc(file.length) : file);
  }
  if (url.pathname === "/rest/v1/rpc/anya_work_get_categories") return send(200, {categories:DEFAULT_CATEGORIES, revision:0});
  if (url.pathname.startsWith("/assets")) {
    if (authorization !== "Bearer local-test-media" || request.headers.cookie) return send(403, { error: "Invalid media authorization" });
    if (url.pathname === "/assets" && request.method === "GET") {
      const items = [sharedFilm, ...(sharedImage ? [sharedImage] : [])].filter(item => item.kind === url.searchParams.get("kind"));
      return send(200, { items, total: items.length });
    }
    if (url.pathname === "/assets" && request.method === "POST") {
      if (!request.headers["idempotency-key"] || body.contentType !== "image/png" ||
          body.project || body.kind || body.origin) return send(400, { error: "Invalid media upload" });
      sharedCreations++;
      sharedImage = {
        id: "00000000-0000-4000-8000-000000000481", project: "anya", kind: "image",
        filename: body.filename, contentType: body.contentType, size: body.size, partSize: 100, status: "uploading",
        fingerprint: body.fingerprint, parts: [],
      };
      return send(201, sharedImage);
    }
    const [, , id, action] = url.pathname.split("/");
    const asset = id === sharedFilm.id ? sharedFilm : id === sharedImage?.id ? sharedImage : undefined;
    if (!asset) return send(404, { error: "No fixture file" });
    if (!action && request.method === "GET") return send(200, asset);
    if (asset !== sharedImage) return send(500, { error: "Existing film operation escaped the legacy API" });
    if (action === "parts") {
      const { partNumber } = body;
      return send(200, { url: "https://shared-files.example.test/upload", partNumber, size: asset.size, expiresAt: "2026-12-31T00:00:00Z" });
    }
    if (action === "complete") { asset.status = "failed"; return send(202, asset); }
    if (action === "retry") { sharedRetries++; asset.status = "ready"; return send(202, asset); }
    if (action === "preview" && asset.status === "ready") {
      return send(200, { id, status: asset.status, playbackUrl: `${backend}/poster.png?shared-preview`,
        expiresAt: "2026-12-31T00:00:00Z" });
    }
  }
  if (["/rest/v1/rpc/anya_work_claim_video_retirements", "/rest/v1/rpc/anya_work_video_retirement_pending"].includes(url.pathname)) {
    if (authorization !== "Bearer local-test-service") return send(403, { error: "Fixture service access required" });
    return send(200, url.pathname.endsWith("anya_work_video_retirement_pending") ? false : []);
  }
  if (url.pathname === "/rest/v1/anya_work_published_posts") {
    const slug = url.searchParams.get("slug");
    if ((!slug && failWorkIndex) || (slug?.startsWith("eq.") && failProject) || (slug?.startsWith("in.") && failSelectedWork)) {
      response.setHeader("Retry-After", "0");
      return send(503, {code:"fixture_unavailable"});
    }
    const selected = slug?.startsWith("in.(") ? slug.slice(4, -1).split(",") : [];
    return send(200, catalogue().filter(post => !withdrawn.includes(post.slug) &&
      (!slug || slug === `eq.${post.slug}` || selected.includes(post.slug))));
  }
  if (url.pathname === "/rest/v1/rpc/anya_publish_portfolio") {
    if (userId !== editor) return send(403, { code: "42501" });
    if (failPublish) return send(503, { code: "fixture_unavailable" });
    if (body.p_revision !== revision || !isDeepStrictEqual(body.p_document, document) || (homepageHistory[0] &&
        (homepageBase !== revision || !isDeepStrictEqual(homepageHistory[0].document, homepageDocument(document))))) {
      return send(409, { code: "40001" });
    }
    document = mergeHomepageDocument(document, body.p_document);
    revision++;
    publishedAt = new Date().toISOString();
    if (homepageHistory[0]) {
      homepageBase = revision;
      keepHomepageDraft(homepageDocument(document));
    }
    return send(200, { revision, updated_at: publishedAt });
  }
  if (url.pathname.startsWith("/rest/v1/rpc/anya_homepage_")) {
    const action = url.pathname.slice("/rest/v1/rpc/anya_homepage_".length);
    if (action === "attest_hosts" && authorization === "Bearer local-test-service") {
      return send(503, { code: "fixture_unavailable" });
    }
    const publishes = action === "publish_reviewed";
    if (action === "resume" ? authorization !== "Bearer local-test-service" || body.p_user !== editor : userId !== editor) {
      return send(403, { code: "42501" });
    }
    if (action === "publish") return send(403, { code: "42501" });
    if (action === "catalogue_revision") return send(200, String(catalogueRevision));
    if (action === "get") {
      if (!homepageHistory[0]) {
        homepageBase = revision;
        keepHomepageDraft(homepageDocument(document));
      }
      return send(200, homepageView());
    }
    if (action === "history") {
      const candidates = homepageHistory.filter(item => body.p_before === null || item.revision < body.p_before);
      const versions = candidates.slice(0, 20).map(({ revision, updated_at }) => ({ revision, updated_at }));
      return send(200, { versions, nextBefore: candidates.length > 20 ? versions.at(-1)?.revision : null });
    }
    if (action === "history_version") {
      const version = homepageHistory.find(item => item.revision === body.p_revision);
      return version ? send(200, version) : send(404, { code: "P0002" });
    }
    const draft = homepageHistory[0];
    if (!draft || body.p_revision !== draft.revision ||
        ((publishes || action === "resume") && (body.p_published_revision !== revision || homepageBase !== revision))) {
      return send(409, { code: "40001" });
    }
    if (action === "publish_reviewed" && body.p_catalogue_revision !== String(catalogueRevision)) {
      return send(412, { code: "PT412" });
    }
    if (action === "save" || action === "restore") {
      const source = action === "restore" && homepageHistory.find(record => record.revision === body.p_source_revision);
      if (action === "restore" && !source) return send(404, { code: "P0002" });
      const next = source ? source.document : mergeHomepageDocument(draft.document, body.p_document);
      if (next.links.some(link => link.href.startsWith("https://xn--bcher-kva.example/"))) {
        return send(428, { code: "PT428" });
      }
      if (action === "restore" || !isDeepStrictEqual(next, draft.document)) keepHomepageDraft(next);
      return send(200, homepageView());
    }
    if (failPublish) return send(503, { code: "fixture_unavailable" });
    if (publishes) {
      if (missingContactLinks((draft.document.contact ?? defaultContact).message, hasResume).length) {
        return send(400, { code: "23514" });
      }
      const next = draft.document.caseStudies ?? [];
      if (next.some(({ slug }) => slug && !document.caseStudies?.some(slot => slot.slug === slug) &&
          !catalogue().some(post => post.slug === slug && !withdrawn.includes(slug)))) return send(400, { code: "23503" });
      document = structuredClone(draft.document);
      keepHomepageDraft(draft.document);
    } else if (action === "resume") {
      const asset = body.p_asset;
      if (asset && !pdfAssets.has(asset)) return send(400, { code: "22023" });
      if (!asset && !hasResume) return send(409, { code: "40001" });
      const contact = !hasResume || !asset ? body.p_contact : null;
      if ((!hasResume || !asset) && (!contact || missingContactLinks(contact.message, Boolean(asset)).length)) {
        return send(400, { code: "23514" });
      }
      if (contact) document = { ...document, contact };
      keepHomepageDraft(contact ? { ...draft.document, contact } : draft.document);
      hasResume = Boolean(asset);
      if (asset) activeResume = asset;
    } else {
      return send(404, { error: "Unknown fixture RPC" });
    }
    revision++;
    homepageBase = revision;
    publishedAt = new Date().toISOString();
    return send(200, homepageView());
  }
  send(404, { error: "Unknown fixture route" });
}).listen(port, "127.0.0.1");

function mergeHomepageDocument(previous: PortfolioDocument, next: unknown): PortfolioDocument {
  const parsed = parseDocument(next);
  return {
    ...parsed,
    caseStudies: parsed.caseStudies ?? previous.caseStudies,
    contact: parsed.contact ?? previous.contact,
    contactStills: parsed.contactStills ?? previous.contactStills,
  };
}
