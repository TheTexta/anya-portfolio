import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { dev } from "astro";
import { DEFAULT_CATEGORIES } from "../src/lib/publishing/content";

const imageId = "00000000-0000-4000-8000-000000000432";
const playbackUrl = "https://media.example.test/anya/published/index.m3u8";
const post = {
  slug: "published-film", title: "Published film", category_id: DEFAULT_CATEGORIES[0]!.id,
  blocks: [
    { type: "image", assetId: imageId, alt: "A published still.", url: "https://untrusted.example/image" },
    { type: "video", videoId: "published-film", playbackUrl },
  ],
};

test("local published Works are opt-in, anonymous, published-only and gated out of production", { timeout: 120_000 }, async () => {
  const requests: { method?: string; path: string; order: string | null; authorization?: string; cookie?: string }[] = [];
  const backend = createServer((request, response) => {
    const url = new URL(request.url!, "http://127.0.0.1");
    requests.push({ method: request.method, path: url.pathname, order:url.searchParams.get("order"), authorization: request.headers.authorization, cookie: request.headers.cookie });
    response.setHeader("Content-Type", "application/json");
    if (request.method !== "GET" || request.headers.authorization !== "Bearer local-test-anon") {
      response.writeHead(403).end("{}");
    } else if (url.pathname === "/rest/v1/anya_work_categories") {
      response.end(JSON.stringify(url.searchParams.has("id") ? DEFAULT_CATEGORIES[0] : DEFAULT_CATEGORIES));
    } else if (url.pathname === "/rest/v1/anya_work_published_posts") {
      const slug = url.searchParams.get("slug");
      response.end(JSON.stringify(!slug || slug === `eq.${post.slug}` || slug === `in.(${post.slug})` ? [post] : []));
    } else {
      response.writeHead(404).end("{}");
    }
  });
  backend.listen(0, "127.0.0.1");
  await once(backend, "listening");

  const values = {
    CMS_ENABLED: "false", ANYA_PUBLISHING_ENABLED: "false", ANYA_DEV_PUBLISHED_WORKS: "true",
    SUPABASE_URL: `http://127.0.0.1:${(backend.address() as AddressInfo).port}`,
    SUPABASE_ANON_KEY: "local-test-anon", SUPABASE_SERVICE_ROLE_KEY: "must-not-be-used",
    ASTRO_TELEMETRY_DISABLED: "1", ASTRO_DISABLE_UPDATE_CHECK: "true", NODE_ENV: "development",
  };
  const previous = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  Object.assign(process.env, values);
  try {
    // Exercise Astro/Vite's literal compile-time gate, not a NODE_ENV substitute.
    for (const development of [true, false]) {
      const server = await dev({
        root: fileURLToPath(new URL("../", import.meta.url)), configFile: false, output: "server", logLevel: "silent",
        devToolbar: { enabled: false }, server: { host: "127.0.0.1", port: 0 },
        vite: { define: { "import.meta.env.DEV": String(development) } },
      });
      const origin = `http://127.0.0.1:${server.address.port}`;
      const read = (path: string, init?: RequestInit) => fetch(`${origin}${path}`, init);
      try {
        requests.length = 0;
        process.env.ANYA_DEV_PUBLISHED_WORKS = "false";
        assert.doesNotMatch(await (await read("/")).text(), /href="\/work\/published-film/);
        assert.equal((await read("/work/published-film")).status, 404);
        assert.equal(requests.length, 0, "the default must remain offline");

        process.env.ANYA_DEV_PUBLISHED_WORKS = "true";
        const home = await (await read("/")).text();
        const published = await read("/work/published-film", { headers: { Cookie: "session=must-not-be-forwarded" } });
        if (development) {
          assert.match(home, /href="\/work\/published-film/);
          assert.match(home, /<h3\b[^>]*><a href="\/work\/published-film"/);
          const legacy = await (await read("/?variant=d")).text();
          assert.match(legacy, /<h3\b[^>]*><a href="\/work\/published-film"/);
          assert.doesNotMatch(legacy, /Read more/);
          assert.ok(home.includes(`src="https://anya-portfolio-liard.vercel.app/api/publishing/images/${imageId}"`));
          assert.doesNotMatch(home, /untrusted\.example|index\.m3u8/);
          assert.equal(published.status, 200);
          const html = await published.text();
          assert.match(html, new RegExp(`src="https://anya-portfolio-liard.vercel.app/api/publishing/images/${imageId}"`));
          assert.ok(html.includes(`src="${playbackUrl}"`));
          assert.doesNotMatch(html, /untrusted\.example/);
          assert.ok(requests.length > 0);
          assert.ok(requests.some(r => r.path.endsWith("/anya_work_categories") && r.order === "position.asc"), "INDEX-001: CMS category order");
          assert.ok(requests.some(r => r.path.endsWith("/anya_work_published_posts") && r.order === "published_at.desc,slug.asc"), "INDEX-001: newest first");
          assert.ok(requests.every((request) => request.method === "GET" &&
            request.authorization === "Bearer local-test-anon" && !request.cookie &&
            ["/rest/v1/anya_work_categories", "/rest/v1/anya_work_published_posts"].includes(request.path)));
        } else {
          assert.doesNotMatch(home, /href="\/work\/published-film/);
          assert.equal(published.status, 404);
          assert.equal(requests.length, 0, "the production gate ignores even an enabled runtime flag");
        }
        assert.equal((await read("/work/unpublished-draft")).status, 404);
        requests.length = 0;
        assert.equal((await read("/work/INVALID")).status, 404);
        assert.equal((await read(`/api/publishing/images/${imageId}`)).status, 404);
        assert.equal((await read("/api/admin/publishing/posts", { method: "POST" })).status, 503);
        assert.equal((await read("/api/admin/publishing/posts/private-draft")).status, 503);
        assert.equal(requests.length, 0, "invalid slugs and disabled admin/storage routes never reach a backend");
      } finally {
        await server.stop();
      }
    }
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    await new Promise<void>((resolve, reject) => backend.close((error) => error ? reject(error) : resolve()));
  }
});
