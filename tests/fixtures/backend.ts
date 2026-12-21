// Loopback-only Supabase-shaped fixture. Never imported by application code.
import { createServer } from "node:http";
import { defaultDocument } from "../../src/lib/cms/default-content";
import { caseStudyLabels, parseDocument } from "../../src/lib/cms/content";
import { DEFAULT_CATEGORIES } from "../../src/lib/publishing/content";
import type { Asset } from "../../src/lib/dextery-media/dextery-media";

const seeded = parseDocument({
  ...defaultDocument,
  caseStudies: caseStudyLabels.map((label, i) => ({ label, slug: ["broadcast", "screen-test", "audience-stories"][i] })),
});
let document = structuredClone(seeded);
let revision = 0;
let failPublish = false;
let failWorkIndex = false;
let hasResume = false;
let publishedAssets: string[] = [];
let withdrawn: string[] = [];
let sharedMembership: boolean | null = false;
let sharedChecks = 0;
const sample = {
  slug: "screen-test", title: "Screen test", category_id: DEFAULT_CATEGORIES[0]!.id,
  blocks: [{type: "heading", text: "Production notes"}, {type: "paragraph", text: "Read the credits.", links: [{start: 9, end: 16, href: "https://example.test/credits"}]}],
};
const secondSample = {
  slug: "audience-stories",
  title: "Audience stories from the first rehearsal through the final curtain and everything in between",
  category_id: DEFAULT_CATEGORIES[1]!.id,
  blocks: [
    {type: "video", videoId: "audience", playbackUrl: "http://127.0.0.1:54329/audience.m3u8", posterUrl: "http://127.0.0.1:54329/poster.png?audience"},
    {type: "paragraph", text: "A second published project with a long title."},
  ],
};
const broadcast = {
  slug: "broadcast", title: "Campus broadcast", category_id: DEFAULT_CATEGORIES[2].id,
  blocks: [
    {type: "video", videoId: "broadcast", playbackUrl: "http://127.0.0.1:54329/film.m3u8", posterUrl: "http://127.0.0.1:54329/poster.png"},
    {type: "heading", text: "Behind the camera"},
    {type: "paragraph", text: "Our crew followed the story across campus. ".repeat(65) + "Closing credits."},
  ],
};
const publishedPosts = [sample, secondSample, broadcast];
let landscape = false;
let extraCategory = false;
const fourth = { id: "00000000-0000-4000-8000-000000000104", name: "Field notes" };
function catalogue() {
  const posts = landscape ? [
    // Exercise the existing presentation crop and poster override by upload ID.
    { ...sample, blocks: [{ ...broadcast.blocks[0], videoId: "992d9444-d7ca-46c8-8469-2fe2d863c161" }, ...sample.blocks] },
    { ...secondSample, blocks: [{ ...secondSample.blocks[0], posterUrl: "http://127.0.0.1:54329/poster.png?wide" }, ...secondSample.blocks.slice(1)] },
    broadcast,
  ] : publishedPosts;
  return extraCategory ? [...posts, { ...sample, slug: "extra", category_id: fourth.id, title: "Unbroken".repeat(18) }] : posts;
}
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

createServer(async (request, response) => {
  response.setHeader("Content-Type", "application/json");
  const url = new URL(request.url || "/", "http://127.0.0.1:54329");
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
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
    hasResume = false;
    publishedAssets = [];
    withdrawn = [];
    landscape = extraCategory = false;
    sharedMembership = false; sharedChecks = 0;
    sharedImage = undefined; sharedCreations = sharedRetries = 0;
    sample.title = "Screen test";
    return send(200, {});
  }
  if (url.pathname === "/__state") {
    if (body.bumpRevision) revision++;
    if (typeof body.failPublish === "boolean") failPublish = body.failPublish;
    if (typeof body.failWorkIndex === "boolean") failWorkIndex = body.failWorkIndex;
    if (typeof body.hasResume === "boolean") hasResume = body.hasResume;
    if (Array.isArray(body.publishedAssets)) publishedAssets = body.publishedAssets;
    if (Array.isArray(body.withdrawn)) withdrawn = body.withdrawn;
    if (typeof body.publishedTitle === "string") sample.title = body.publishedTitle;
    if (typeof body.landscape === "boolean") landscape = body.landscape;
    if (typeof body.extraCategory === "boolean") extraCategory = body.extraCategory;
    if (Array.isArray(body.selections)) {
      document = parseDocument({ ...document, caseStudies: caseStudyLabels.map((label, i) => ({ label, slug: body.selections[i] ?? null })) });
    }
    if (body.sharedMembership === null || typeof body.sharedMembership === "boolean") sharedMembership = body.sharedMembership;
    return send(200, { document, revision, sharedChecks, sharedCreations, sharedRetries });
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
  if (url.pathname === "/rest/v1/anya_portfolio_content") return send(200, { document, revision, updated_at: new Date().toISOString() });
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
  if (url.pathname === "/rest/v1/rpc/anya_work_has_resume") return send(200, hasResume);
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
      return send(200, { id, status: asset.status, playbackUrl: "http://127.0.0.1:54329/poster.png?shared-preview",
        expiresAt: "2026-12-31T00:00:00Z" });
    }
  }
  if (["/rest/v1/rpc/anya_work_claim_video_retirements", "/rest/v1/rpc/anya_work_video_retirement_pending"].includes(url.pathname)) {
    if (authorization !== "Bearer local-test-service") return send(403, { error: "Fixture service access required" });
    return send(200, url.pathname.endsWith("anya_work_video_retirement_pending") ? false : []);
  }
  if (url.pathname === "/rest/v1/anya_work_published_posts") {
    const slug = url.searchParams.get("slug");
    if (!slug && failWorkIndex) return send(503, {code:"fixture_unavailable"});
    const selected = slug?.startsWith("in.(") ? slug.slice(4, -1).split(",") : [];
    return send(200, catalogue().filter(post => !withdrawn.includes(post.slug) &&
      (!slug || slug === `eq.${post.slug}` || selected.includes(post.slug))));
  }
  if (url.pathname === "/rest/v1/rpc/anya_publish_portfolio") {
    if (userId !== editor) return send(403, { code: "42501" });
    if (failPublish) return send(503, { code: "fixture_unavailable" });
    if (body.p_revision !== revision) return send(409, { code: "40001" });
    document = parseDocument(body.p_document);
    revision++;
    return send(200, { revision, updated_at: new Date().toISOString() });
  }
  send(404, { error: "Unknown fixture route" });
}).listen(54329, "127.0.0.1");
