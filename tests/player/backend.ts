// Player-only loopback fixture; no live service, credentials, uploads, or database writes.
import { createServer } from "node:http";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createMediaLifecycle } from "./media-lifecycle";
import { DEFAULT_CATEGORIES } from "../../src/lib/publishing/content";
import { defaultDocument } from "../../src/lib/cms/default-content";

const fixture = createMediaLifecycle();
const { media } = fixture;
const port = Number(process.env.PLAYER_FIXTURE_PORT ?? 54338);
const origin = `http://127.0.0.1:${port}`;
const videoArgs = ["-f", "lavfi", "-i", "testsrc2=size=480x270:rate=24", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100",
  "-t", "60", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-g", "48", "-c:a", "aac"];
for (const [name, extra] of [
  ["film.mp4", ["-movflags", "+faststart"]],
  ...[144, 270].map(height => [`${height}p.m3u8`, ["-vf", `scale=-2:${height}`, "-f", "hls", "-hls_time", "2",
    "-hls_playlist_type", "vod", "-hls_segment_type", "fmp4", "-hls_fmp4_init_filename", `${height}p-init.mp4`]] as const),
] as const) {
  await fixture.generate(["-hide_banner", "-loglevel", "error", ...videoArgs, ...extra, join(media, name)]);
}
writeFileSync(join(media, "master.m3u8"), [
  "#EXTM3U", "#EXT-X-INDEPENDENT-SEGMENTS",
  "#EXT-X-STREAM-INF:BANDWIDTH=450000,RESOLUTION=256x144", "144p.m3u8",
  "#EXT-X-STREAM-INF:BANDWIDTH=1600000,RESOLUTION=480x270", "270p.m3u8", "",
].join("\n"));
const id = "00000000-0000-4000-8000-000000000001";
const user = { id, email: "anya@example.test", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
const token = [Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url"),
  Buffer.from(JSON.stringify({ sub: id, role: "authenticated", aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url"), "local-test-signature"].join(".");
const sample = {
  slug: "player-fixture", title: "Synthetic player fixture", category_id: DEFAULT_CATEGORIES[0]!.id,
  blocks: ["First film", "Second film"].map((caption, index) => ({ type: "video", videoId: `film-${index}`,
    caption, playbackUrl: `${origin}/media/master.m3u8${index ? "?film=second" : ""}`, posterUrl: `${origin}/media/poster.svg` })),
};

const server = createServer(async (request, response) => {
  const url = new URL(request.url || "/", origin);
  response.setHeader("Access-Control-Allow-Origin", "*");
  if (url.pathname === "/media/poster.svg") {
    response.writeHead(200, { "Content-Type": "image/svg+xml" });
    response.end('<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270"><rect width="480" height="270" fill="navy"/></svg>');
    return;
  }
  if (url.pathname.startsWith("/media/")) {
    const name = url.pathname.slice("/media/".length);
    if (!/^(film\.mp4|master\.m3u8|(?:144|270)p(?:\d+\.m4s|\.m3u8|-init\.mp4))$/.test(name)) { response.writeHead(404); response.end(); return; }
    let bytes = readFileSync(join(media, name));
    // Like the preview service, a renewed master supplies its own child URLs.
    // The token deliberately differs from the master's query string.
    if (name === "master.m3u8" && url.searchParams.has("fresh")) {
      const fresh = encodeURIComponent(url.searchParams.get("fresh")!);
      const playlist = bytes.toString().replace(/^(\d+p)\.m3u8$/gm, (_, label) =>
        `${label}.m3u8?fixtureGrant=${label}-${fresh}`);
      bytes = Buffer.from(playlist);
    }
    const range = request.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
    const start = Number(range?.[1] || 0);
    const end = Math.min(Number(range?.[2] || bytes.length - 1), bytes.length - 1);
    if (start > end) { response.writeHead(416, { "Content-Range": `bytes */${bytes.length}` }); response.end(); return; }
    const type = name.endsWith(".m3u8") ? "application/vnd.apple.mpegurl" : "video/mp4";
    response.writeHead(range ? 206 : 200, {
      "Content-Type": type, "Content-Length": end - start + 1, "Accept-Ranges": "bytes",
      ...(range ? { "Content-Range": `bytes ${start}-${end}/${bytes.length}` } : {}),
    });
    response.end(bytes.subarray(start, end + 1)); return;
  }
  response.setHeader("Content-Type", "application/json");
  const send = (value: unknown) => response.end(JSON.stringify(value));
  if (url.pathname === "/health") return send({});
  if (url.pathname === "/auth/v1/token") return send({ access_token: token, refresh_token: "local-test-refresh", expires_in: 3600, token_type: "bearer", user });
  if (url.pathname === "/auth/v1/user") return send(user);
  if (url.pathname === "/rest/v1/rpc/anya_is_editor") return send(true);
  if (url.pathname === "/rest/v1/anya_portfolio_content") return send({ document: defaultDocument, revision: 0, updated_at: null });
  if (url.pathname === "/rest/v1/anya_work_categories") return send(url.searchParams.has("id") ? DEFAULT_CATEGORIES[0] : DEFAULT_CATEGORIES);
  if (url.pathname === "/rest/v1/anya_work_published_posts" && url.searchParams.get("slug") === "eq.captioned-film") {
    return send([{ ...sample, slug:"captioned-film", blocks:[
      {...sample.blocks[0], track:{kind:"captions",language:"en",vtt:"WEBVTT\n\n00:00.000 --> 00:59.900\n[Wind]"}},
      sample.blocks[1],
    ] }]);
  }
  if (url.pathname === "/rest/v1/anya_work_published_posts" && url.searchParams.get("slug") === "eq.cropped-film") {
    return send([{ ...sample, slug: "cropped-film", blocks: [
      { ...sample.blocks[0], videoId: "992d9444-d7ca-46c8-8469-2fe2d863c161" },
      { type: "paragraph", text: "Production notes." },
    ] }]);
  }
  if (url.pathname === "/rest/v1/anya_work_published_posts" && url.searchParams.get("slug") === "eq.text-led-film") {
    return send([{ ...sample, slug: "text-led-film", blocks: [
      { type: "paragraph", text: "Production notes." }, ...sample.blocks,
    ] }]);
  }
  if (url.pathname === "/rest/v1/anya_work_published_posts") return send(url.searchParams.get("slug") === "eq.player-fixture" ? [sample] : []);
  response.writeHead(404); send({ error: "Unknown player fixture route" });
});
fixture.attach(server);
server.listen(port, "127.0.0.1");
