import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_CATEGORIES, parseBlocks, parseProjectDetails, slugBase } from "../src/lib/publishing/content";
import { caseStudyPreview, loadPublishedPost, loadWorkIndex, publicBlocks } from "../src/lib/publishing/public.server";
import { assetResponse, localS3Endpoint, MAX_FILE_BYTES, readUpload, validatePdf } from "../src/lib/publishing/storage.server";
import { createVideo, deliveryUrl, loadVideoPolicy, parseParts, parseVideoPreview, parseVideoState, videoRequest } from "../src/lib/publishing/video.server";
import { readPublishingJson } from "../src/lib/publishing/http.server";
import { ALL as adminRoute } from "../src/pages/api/admin/publishing/[...action]";
import { GET as publicRoute } from "../src/pages/api/publishing/[...action]";
import type { SupabaseClient } from "@supabase/supabase-js";

test("case studies keep the full paragraph text for layout and choose the first usable still, never a stream", () => {
  const image = { type: "image", assetId: "still", url: "/still.webp", alt: "On set" } as const;
  const video = { type: "video", videoId: "film", playbackUrl: "/film.m3u8" } as const;
  assert.deepEqual(caseStudyPreview([video]), {excerpt: "", media: null});
  assert.deepEqual(caseStudyPreview([video, image]), {excerpt: "", media: {src: image.url, alt: image.alt}});
  assert.deepEqual(caseStudyPreview([{...video, posterUrl:"/first.webp"}, {...video, posterUrl:"/second.webp"}]).media?.fallbackImage,
    {src:"/second.webp", alt:""});
  const preview = caseStudyPreview([
    {type: "heading", text: "Film title"},
    {...video, posterUrl: "/poster.webp"}, image,
    {type: "paragraph", text: "  A\n   film. "}, {type: "paragraph", text: "On set. ".repeat(40)},
  ]);
  assert.deepEqual(preview.media, {src: "/poster.webp", alt: "", stream: video.playbackUrl, videoId: video.videoId,
    fallbackImage: {src: image.url, alt: image.alt}});
  assert.equal(preview.excerpt, `A film. ${"On set. ".repeat(40).trim()}`);
});

test("PROJECT-015 and MEDIA-023 validate credits and distinguish deliberate decoration from missing alt", () => {
  assert.deepEqual(parseProjectDetails({role:" Writer ", year:"2026"}), {role:"Writer", year:"2026"});
  for (const invalid of [null, [], {year:"20"}, {role:" "}, {organisation:"a".repeat(121)}, {homepageExcerpt:"x".repeat(601)}, {privateUrl:"url"}]) {
    assert.throws(() => parseProjectDetails(invalid));
  }
  const image = { type:"image", assetId:DEFAULT_CATEGORIES[0].id, alt:"" };
  assert.throws(() => parseBlocks([image]));
  assert.throws(() => parseBlocks([{...image, decorative:true, alt:"Credits"}]));
  assert.deepEqual(parseBlocks([{...image, decorative:true}]), [{...image, decorative:true}]);
});

test("video state forwards measured progress and drops unknown or malformed telemetry", () => {
  const state = { id: "original", status: "processing" };
  assert.deepEqual(parseVideoState({ ...state, progress: { stage: "encoding", height: 720, percent: 57, details: "internal" } }).progress,
    { stage: "encoding", height: 720, percent: 57 });
  assert.deepEqual(parseVideoState({ ...state, progress: { stage: "checking", percent: 101 } }).progress, { stage: "checking" });
  assert.deepEqual(parseVideoState({ ...state, progress: { stage: "__proto__" } }), state);
  assert.deepEqual(parseVideoState(state), state);
});

test("publishing preserves ordered content, strips media URL input and validates text links", () => {
  const id = DEFAULT_CATEGORIES[0].id;
  assert.deepEqual(parseBlocks([
    { type: "heading", text: "A title", links: [{ start: 2, end: 7, href: "https://example.com/" }] },
    { type: "image", assetId: id, alt: "A film still", url: "https://untrusted.example/image" },
    { type: "video", videoId: "project-video_1", playbackUrl: "https://untrusted.example/video" },
  ]), [
    { type: "heading", text: "A title", links: [{ start: 2, end: 7, href: "https://example.com/" }] },
    { type: "image", assetId: id, alt: "A film still" },
    { type: "video", videoId: "project-video_1" },
  ]);
  for (const href of ["javascript:alert(1)", "mailto:a@example.com", "https://a:b@example.com", "https://example.com/ bad", "https://example.com\\@evil.test/"]) {
    assert.throws(() => parseBlocks([{ type: "paragraph", text: "hello", links: [{ start: 0, end: 5, href }] }]));
  }
  for (const links of [
    [{ start: 0, end: 3, href: "https://example.com" }, { start: 2, end: 5, href: "https://example.com" }],
    [{ start: -1, end: 5, href: "https://example.com" }],
    [{ start: 1.5, end: 5, href: "https://example.com" }],
    [{ start: 0, end: 6, href: "https://example.com" }],
  ]) assert.throws(() => parseBlocks([{ type: "paragraph", text: "hello", links }]));
  assert.throws(() => parseBlocks([{ type: "paragraph", text: "🖤a", links: [{ start: 1, end: 2, href: "https://example.com" }] }]));
  assert.doesNotThrow(() => parseBlocks([{ type: "paragraph", text: "🖤a", links: [{ start: 0, end: 2, href: "https://example.com" }] }]));
  assert.equal(slugBase("L’été — Film!"), "l-ete-film");
  assert.throws(() => parseBlocks([{ type: "image", assetId: id, alt: "" }]));
  assert.throws(() => parseBlocks([{ type: "video", videoId: "../another-project" }]));
});

test("publishing feature flag is additive and defaults off, including with CMS enabled", async () => {
  const before = { cms: process.env.CMS_ENABLED, publishing: process.env.ANYA_PUBLISHING_ENABLED };
  try {
    process.env.CMS_ENABLED = "true";
    delete process.env.ANYA_PUBLISHING_ENABLED;
    assert.deepEqual(await loadWorkIndex(), {
      categories: DEFAULT_CATEGORIES.map((category) => ({ ...category, posts: [] })),
    });
    assert.equal(await loadPublishedPost("draft"), null);
    process.env.CMS_ENABLED = "false";
    process.env.ANYA_PUBLISHING_ENABLED = "true";
    assert.equal(await loadPublishedPost("draft"), null);
  } finally {
    if (before.cms === undefined) delete process.env.CMS_ENABLED; else process.env.CMS_ENABLED = before.cms;
    if (before.publishing === undefined) delete process.env.ANYA_PUBLISHING_ENABLED; else process.env.ANYA_PUBLISHING_ENABLED = before.publishing;
  }
});

test("published views use server URLs and do not accept credential-bearing delivery", () => {
  const id = DEFAULT_CATEGORIES[0].id;
  assert.deepEqual(publicBlocks([{ type: "image", assetId: id, alt: "Still", url: "https://evil.test/" }]), [
    { type: "image", assetId: id, alt: "Still", url: `/api/publishing/images/${id}` },
  ]);
  assert.throws(() => publicBlocks([{ type: "video", videoId: "video", playbackUrl: "https://user:secret@example.com" }]));
  assert.throws(() => deliveryUrl("javascript:alert(1)"));
  assert.deepEqual(parseVideoState({ id: "video", status: "failed", error: "secret service failure", internalToken: "secret" }), {
    id: "video", status: "failed", error: "The original video could not be processed. Try another file.",
  });
  assert.deepEqual(parseVideoState({ id: "video", status: "failed", error: "Video exceeds this project's 1800-second duration limit. Upload a shorter video." }), {
    id: "video", status: "failed", error: "Video too long. Upload a shorter version.", retryable: false,
  });
  const resolutionError = "Video exceeds the safe native-resolution limit (4096 pixels per side and 8847360 pixels, before and after rotation/SAR). Upload a smaller export; the original is retained.";
  const tooLarge = parseVideoState({ id: "video", status: "failed", error: resolutionError });
  assert.equal(tooLarge.retryable, false);
  assert.match(tooLarge.error!, /smaller export/);
  assert.throws(() => parseParts([{ partNumber: 1, etag: "a" }, { partNumber: 1, etag: "b" }]));
});

test("ACCESS-018: only valid stored image dimensions reach the reader", () => {
  const image = { type: "image", assetId: DEFAULT_CATEGORIES[0].id, alt: "A still" };
  const dimensions = { width: 512, height: 1024 };
  assert.deepEqual(parseBlocks([{ ...image, dimensions }]), [image]);
  assert.deepEqual(publicBlocks([{ ...image, dimensions }]), [
    { ...image, dimensions, url: `/api/publishing/images/${image.assetId}` },
  ]);
  for (const invalid of [undefined, null, { width: 0, height: 100 }, { width: 100 }, { width: 1025, height: 100 },
    { width: 1.5, height: 100 }, { width: "512", height: 1024 }]) {
    assert.deepEqual(parseBlocks([{ ...image, dimensions: invalid }], { stored: true }), [image]);
  }
});

test("resume bytes are checked and always delivered as sandboxed attachments", async () => {
  const pdf = Buffer.from("%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n");
  assert.doesNotThrow(() => validatePdf(pdf));
  assert.throws(() => validatePdf(Buffer.from("<html>not a PDF</html>")));
  assert.throws(() => validatePdf(Buffer.from("%PDF-1.7\n/JavaScript (alert(1))\n%%EOF")));
  assert.throws(() => validatePdf(Buffer.from("%PDF-1.7\ntruncated")));
  const response = assetResponse(pdf, "pdf");
  assert.match(response.headers.get("content-disposition")!, /^attachment;/);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.match(response.headers.get("content-security-policy")!, /sandbox/);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  const form = new FormData();
  form.set("file", new File([pdf], "resume.pdf", { type: "application/pdf" }));
  assert.equal((await readUpload(new Request("http://localhost/upload", { method: "POST", body: form }))).size, pdf.length);
  await assert.rejects(readUpload(new Request("http://localhost/upload", {
    method: "POST", headers: { "Content-Type": "multipart/form-data; boundary=fixture", "Content-Length": String(MAX_FILE_BYTES + 100_000) },
    body: "fixture",
  })));
});

test("local S3 override is development-only, loopback-only, and requires an explicit port", () => {
  const old = { endpoint: process.env.ANYA_PUBLISHING_LOCAL_S3_ENDPOINT, node: process.env.NODE_ENV };
  try {
    process.env.NODE_ENV = "test";
    for (const endpoint of ["https://127.0.0.1:5000", "http://example.com:5000", "http://localhost", "http://user:pass@localhost:5000", "http://127.0.0.1:5000/path"]) {
      process.env.ANYA_PUBLISHING_LOCAL_S3_ENDPOINT = endpoint;
      assert.throws(() => localS3Endpoint());
    }
    process.env.ANYA_PUBLISHING_LOCAL_S3_ENDPOINT = "http://127.0.0.1:5000";
    assert.equal(localS3Endpoint(), "http://127.0.0.1:5000");
    process.env.NODE_ENV = "production";
    assert.throws(() => localS3Endpoint());
  } finally {
    if (old.endpoint === undefined) delete process.env.ANYA_PUBLISHING_LOCAL_S3_ENDPOINT; else process.env.ANYA_PUBLISHING_LOCAL_S3_ENDPOINT = old.endpoint;
    if (old.node === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = old.node;
  }
});

test("shared video token stays in server requests and remote failures are redacted", async () => {
  const originalFetch = globalThis.fetch;
  const before = { url: process.env.ANYA_VIDEO_API_URL, token: process.env.ANYA_VIDEO_API_TOKEN };
  try {
    process.env.ANYA_VIDEO_API_URL = "https://video.example.test/project/anya";
    process.env.ANYA_VIDEO_API_TOKEN = "private-project-token";
    globalThis.fetch = async (input, init) => {
      assert.equal(input, "https://video.example.test/project/anya/videos/video/publish");
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer private-project-token");
      assert.equal(init?.redirect, "error");
      assert.deepEqual(JSON.parse(init?.body as string), { reference: "anya-work:post:generation" });
      return new Response(JSON.stringify({ error: "private-project-token upstream stack" }), { status: 500 });
    };
    await assert.rejects(videoRequest("/videos/video/publish", "POST", { reference: "anya-work:post:generation" }),
      (error: Error) => !error.message.includes("private-project-token"));
  } finally {
    globalThis.fetch = originalFetch;
    if (before.url === undefined) delete process.env.ANYA_VIDEO_API_URL; else process.env.ANYA_VIDEO_API_URL = before.url;
    if (before.token === undefined) delete process.env.ANYA_VIDEO_API_TOKEN; else process.env.ANYA_VIDEO_API_TOKEN = before.token;
  }
});

test("video reservation retries forward identity and register the same ID without overwriting the owner", async () => {
  const originalFetch = globalThis.fetch;
  const before = { url: process.env.ANYA_VIDEO_API_URL, token: process.env.ANYA_VIDEO_API_TOKEN };
  let calls = 0;
  const client = { from: (table: string) => {
    assert.equal(table, "anya_work_videos");
    return { upsert: async (value: unknown, options: unknown) => {
      calls++;
      assert.deepEqual(value, { id: "same-video", created_by: "editor" });
      assert.deepEqual(options, { onConflict: "id", ignoreDuplicates: true });
      return { error: null };
    } };
  } } as unknown as SupabaseClient;
  try {
    process.env.ANYA_VIDEO_API_URL = "https://video.example.test";
    process.env.ANYA_VIDEO_API_TOKEN = "server-token";
    globalThis.fetch = async (_url, init) => {
      assert.equal(new Headers(init?.headers).get("idempotency-key"), "original-fingerprint");
      assert.equal(JSON.parse(init?.body as string).fingerprint, "original-fingerprint");
      return Response.json({ id: "same-video", status: "uploading", partSize: 8 * 1024 ** 2 });
    };
    const input = { filename: "original.mov", size: 40 * 1024 ** 3, contentType: "video/quicktime",
      fingerprint: "original-fingerprint", idempotencyKey: "original-fingerprint" };
    // The UI persists its key in JSON rather than setting a request header.
    await createVideo(client, "editor", input);
    await createVideo(client, "editor", input, "original-fingerprint");
    await assert.rejects(createVideo(client, "editor", input, "different-key"), /do not match/);
    for (const idempotencyKey of ["", "short", "bad/key@example", "\r\ninjected", 123, null, "x".repeat(129)]) {
      await assert.rejects(createVideo(client, "editor", { ...input, idempotencyKey }), /Invalid upload idempotency key/);
    }
    await assert.rejects(createVideo(client, "editor", { ...input, fingerprint: "x".repeat(201) }), /fingerprint/i);
    await assert.rejects(createVideo(client, "editor", { ...input, filename: "first\nsecond.mov" }), /valid original video/);
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
    if (before.url === undefined) delete process.env.ANYA_VIDEO_API_URL; else process.env.ANYA_VIDEO_API_URL = before.url;
    if (before.token === undefined) delete process.env.ANYA_VIDEO_API_TOKEN; else process.env.ANYA_VIDEO_API_TOKEN = before.token;
  }
});

test("video policy comes from the project service and size refusals are clear without leaking upstream details", async () => {
  const originalFetch = globalThis.fetch;
  const before = { url: process.env.ANYA_VIDEO_API_URL, token: process.env.ANYA_VIDEO_API_TOKEN };
  let policy: unknown = { maxBytes: 20 * 1024 ** 3, contentTypes: ["video/mp4", "video/quicktime"], internalToken: "never-return" };
  let requests = 0;
  try {
    process.env.ANYA_VIDEO_API_URL = "https://video.example.test";
    process.env.ANYA_VIDEO_API_TOKEN = "server-token";
    globalThis.fetch = async (input, init) => {
      requests++;
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer server-token");
      if (String(input).endsWith("/policy")) {
        assert.equal(init?.method, "GET");
        return Response.json(policy);
      }
      assert.equal(input, "https://video.example.test/videos");
      assert.equal(JSON.parse(init?.body as string).size, 150 * 1024 ** 3);
      return Response.json({ error: "private service configuration server-token" }, { status: 413 });
    };
    assert.deepEqual(await loadVideoPolicy(), { maxBytes: 20 * 1024 ** 3, contentTypes: ["video/mp4", "video/quicktime"] });
    policy = { maxBytes: 2 * 1024 ** 3, maxDurationSeconds: 1800, contentTypes: ["video/mp4"] };
    assert.deepEqual(await loadVideoPolicy(), policy);
    for (policy of [
      { maxBytes: -1, contentTypes: ["video/mp4"] }, { maxBytes: 1024, contentTypes: [] },
      { maxBytes: 1024, contentTypes: ["video/mp4\r\ninjected"] },
      { maxBytes: 1024, contentTypes: ["video/mp4"], maxDurationSeconds: -1 },
    ]) await assert.rejects(loadVideoPolicy(), /invalid upload policy/);
    const client = { from: () => { throw new Error("Rejected uploads must never be registered."); } } as unknown as SupabaseClient;
    await assert.rejects(createVideo(client, "editor", { filename: "large.mov", size: 150 * 1024 ** 3, contentType: "video/quicktime" }),
      (error: unknown) => {
        const failure = error as { status: number; message: string };
        return failure.status === 413 && /choose a smaller file/i.test(failure.message) &&
          !/100|20|server-token|private service/.test(failure.message);
      });
    assert.equal(requests, 7);
    globalThis.fetch = async () => Response.json({ error: "private service configuration server-token" }, { status: 429 });
    await assert.rejects(createVideo(client, "editor", { filename: "film.mp4", size: 1000, contentType: "video/mp4" }),
      (error: unknown) => (error as { status: number }).status === 429 && /finish or cancel an existing upload/i.test((error as Error).message));
  } finally {
    globalThis.fetch = originalFetch;
    if (before.url === undefined) delete process.env.ANYA_VIDEO_API_URL; else process.env.ANYA_VIDEO_API_URL = before.url;
    if (before.token === undefined) delete process.env.ANYA_VIDEO_API_TOKEN; else process.env.ANYA_VIDEO_API_TOKEN = before.token;
  }
});

test("private video preview preserves validated expiry while dropping unrelated service fields", () => {
  const preview = { playbackUrl: "https://private.example.test/preview", posterUrl: "https://private.example.test/poster",
    expiresAt: "2026-12-08T12:00:00.000Z" };
  const response = { ...preview, id: "selected", internalToken: "never-return" };
  assert.deepEqual(parseVideoPreview(response, "selected"), preview);
  assert.equal(parseVideoPreview({ ...response, expiresAt: 1_800_000_000 }, "selected").expiresAt, 1_800_000_000);
  assert.throws(() => parseVideoPreview({ ...response, expiresAt: "private arbitrary service text" }, "selected"), /invalid preview expiry/);
  assert.throws(() => parseVideoPreview(response, "other"), /selected film/);
  assert.throws(() => parseVideoPreview(preview, "selected"), /selected film/);
});

test("public image authorization serializes its containment filter as JSONB, not a PostgreSQL array", async () => {
  const originalFetch = globalThis.fetch;
  const keys = ["CMS_ENABLED", "ANYA_PUBLISHING_ENABLED", "SUPABASE_URL", "SUPABASE_ANON_KEY"] as const;
  const before = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const id = DEFAULT_CATEGORIES[0].id;
  let requests = 0;
  try {
    Object.assign(process.env, { CMS_ENABLED: "true", ANYA_PUBLISHING_ENABLED: "true",
      SUPABASE_URL: "https://database.example.test", SUPABASE_ANON_KEY: "local-anon-key" });
    globalThis.fetch = async (input) => {
      requests++;
      const url = new URL(String(input));
      assert.equal(url.pathname, "/rest/v1/anya_work_published_posts");
      assert.equal(url.searchParams.get("blocks"), `cs.${JSON.stringify([{ type: "image", assetId: id }])}`);
      return Response.json([]);
    };
    const response = await publicRoute({ params: { action: `images/${id}` } } as never);
    assert.equal((response as Response).status, 404);
    assert.equal(requests, 1);
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of keys) {
      if (before[key] === undefined) delete process.env[key]; else process.env[key] = before[key];
    }
  }
});

test("publishing JSON accepts a valid Unicode save larger than the homepage CMS limit", async () => {
  const blocks = parseBlocks([{ type: "paragraph", text: "文".repeat(20_000) }, { type: "paragraph", text: "文".repeat(20_000) }]);
  const body = JSON.stringify({ title: "Film", categoryId: DEFAULT_CATEGORIES[0].id, revision: 1, blocks });
  assert.ok(Buffer.byteLength(body) > 96_000);
  assert.deepEqual((await readPublishingJson(new Request("http://localhost/save", {
    method: "PUT", headers: { "Content-Type": "application/json" }, body,
  }))).blocks, blocks);
});

test("disabled endpoints never access auth, storage or video; mutations require the same origin", async () => {
  const before = { cms: process.env.CMS_ENABLED, enabled: process.env.ANYA_PUBLISHING_ENABLED, site: process.env.SITE_URL };
  try {
    process.env.CMS_ENABLED = "true";
    delete process.env.ANYA_PUBLISHING_ENABLED;
    const disabled = await adminRoute({ request: new Request("http://localhost/api/admin/publishing/posts"), params: { action: "posts" } } as never);
    assert.equal((disabled as Response).status, 503);
    const hidden = await publicRoute({ params: { action: "resume" } } as never);
    assert.equal((hidden as Response).status, 404);
    process.env.ANYA_PUBLISHING_ENABLED = "true";
    process.env.SITE_URL = "http://localhost";
    const denied = await adminRoute({
      request: new Request("http://localhost/api/admin/publishing/posts", { method: "POST", headers: { Origin: "https://outsider.test" } }),
      params: { action: "posts" },
    } as never);
    assert.equal((denied as Response).status, 403);
  } finally {
    for (const [key, value] of [["CMS_ENABLED", before.cms], ["ANYA_PUBLISHING_ENABLED", before.enabled], ["SITE_URL", before.site]]) {
      if (value === undefined) delete process.env[key!]; else process.env[key!] = value;
    }
  }
});
