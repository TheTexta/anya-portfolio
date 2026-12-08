// Player-only loopback fixture; no live service, credentials, uploads, or database writes.
import { createServer } from "node:http";
import { mkdtempSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { DEFAULT_CATEGORIES } from "../../src/lib/publishing/content";
import { defaultDocument } from "../../src/lib/cms/default-content";

const media = mkdtempSync(join(tmpdir(), "opencode/anya-player-media-"));
const videoArgs = ["-f", "lavfi", "-i", "testsrc2=size=480x270:rate=24", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100",
  "-t", "16", "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-g", "48", "-c:a", "aac"];
for (const [name, extra] of [["film.mp4", ["-movflags", "+faststart"]], ["master.m3u8", ["-f", "hls", "-hls_time", "4", "-hls_playlist_type", "vod"]]] as const) {
  const result = spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", ...videoArgs, ...extra, join(media, name)]);
  if (result.status !== 0) throw new Error(`Synthetic player fixture needs ffmpeg: ${result.stderr}`);
}
const id = "00000000-0000-4000-8000-000000000001";
const user = { id, email: "anya@example.test", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
const token = [Buffer.from('{"alg":"HS256","typ":"JWT"}').toString("base64url"),
  Buffer.from(JSON.stringify({ sub: id, role: "authenticated", aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url"), "local-test-signature"].join(".");
const sample = {
  slug: "player-fixture", title: "Synthetic player fixture", category_id: DEFAULT_CATEGORIES[0]!.id,
  blocks: ["First film", "Second film"].map((caption, index) => ({ type: "video", videoId: `film-${index}`,
    caption, playbackUrl: "http://127.0.0.1:54338/media/master.m3u8" })),
};

createServer(async (request, response) => {
  const url = new URL(request.url || "/", "http://127.0.0.1:54338");
  response.setHeader("Access-Control-Allow-Origin", "*");
  if (url.pathname.startsWith("/media/")) {
    const name = url.pathname.slice("/media/".length);
    if (!/^(film\.mp4|master(?:\d+\.ts|\.m3u8))$/.test(name)) { response.writeHead(404); response.end(); return; }
    const bytes = readFileSync(join(media, name));
    const start = Number(request.headers.range?.match(/^bytes=(\d+)-/)?.[1] || 0);
    const type = name.endsWith(".mp4") ? "video/mp4" : name.endsWith(".ts") ? "video/mp2t" : "application/vnd.apple.mpegurl";
    response.writeHead(request.headers.range ? 206 : 200, {
      "Content-Type": type, "Content-Length": bytes.length - start, "Accept-Ranges": "bytes",
      ...(request.headers.range ? { "Content-Range": `bytes ${start}-${bytes.length - 1}/${bytes.length}` } : {}),
    });
    response.end(bytes.subarray(start)); return;
  }
  response.setHeader("Content-Type", "application/json");
  const send = (value: unknown) => response.end(JSON.stringify(value));
  if (url.pathname === "/health") return send({});
  if (url.pathname === "/auth/v1/token") return send({ access_token: token, refresh_token: "local-test-refresh", expires_in: 3600, token_type: "bearer", user });
  if (url.pathname === "/auth/v1/user") return send(user);
  if (url.pathname === "/rest/v1/rpc/anya_is_editor") return send(true);
  if (url.pathname === "/rest/v1/anya_portfolio_content") return send({ document: defaultDocument, revision: 0, updated_at: null });
  if (url.pathname === "/rest/v1/anya_work_categories") return send(url.searchParams.has("id") ? DEFAULT_CATEGORIES[0] : DEFAULT_CATEGORIES);
  if (url.pathname === "/rest/v1/anya_work_published_posts") return send(url.searchParams.get("slug") === "eq.player-fixture" ? [sample] : []);
  response.writeHead(404); send({ error: "Unknown player fixture route" });
}).listen(54338, "127.0.0.1");
