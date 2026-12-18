import assert from "node:assert/strict";
import test from "node:test";
import { parseVideoMaster, videoResolutionChoices } from "../src/lib/video-quality";

test("quality identities use actual resolutions, short-edge portrait labels, and highest eligible bitrate", () => {
  const levels = [
    { width: 1920, height: 1080, bitrate: 5_000_000 },
    { width: 640, height: 360, bitrate: 800_000 },
    { width: 1080, height: 1920, bitrate: 5_000_000 },
    { width: 1920, height: 1080, bitrate: 6_000_000 },
    { width: 0, height: 0 },
  ];
  assert.deepEqual(videoResolutionChoices(levels), [
    { id: "1080x1920", label: "1080p", index: 2 },
    { id: "1920x1080", label: "1080p", index: 3 },
    { id: "640x360", label: "360p", index: 1 },
  ]);
  assert.deepEqual(videoResolutionChoices([...levels].reverse()).map(({ id, label }) => ({ id, label })),
    videoResolutionChoices(levels).map(({ id, label }) => ({ id, label })));
});

test("master parsing retains independent signed variant URLs and quoted codec lists", () => {
  const variants = parseVideoMaster(`#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=1168000,CODECS="avc1.640028,mp4a.40.2",RESOLUTION=640x360
https://private.example.test/preview/film/v640/index.m3u8?expires=42&signature=variant-only
#EXT-X-STREAM-INF:AVERAGE-BANDWIDTH=2500000,BANDWIDTH=3378000,RESOLUTION=720x1280
v1280/index.m3u8
`, "https://private.example.test/preview/film/master.m3u8?expires=42&signature=master-only");
  assert.deepEqual(variants, [
    { width: 640, height: 360, bitrate: 1168000, codecs: "avc1.640028,mp4a.40.2",
      url: "https://private.example.test/preview/film/v640/index.m3u8?expires=42&signature=variant-only" },
    { width: 720, height: 1280, bitrate: 2500000,
      url: "https://private.example.test/preview/film/v1280/index.m3u8" },
  ]);
});

test("bad metadata, unsafe URIs, media playlists, and external-audio variants do not become fake manual choices", () => {
  const manifest = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=42,RESOLUTION=640x360
javascript:alert(1)
#EXT-X-STREAM-INF:BANDWIDTH=42,RESOLUTION=640x360
https://user:password@example.test/playlist.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=42,RESOLUTION=0x360
empty.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=42,RESOLUTION=640x360,AUDIO="external"
silent-video.m3u8
#EXT-X-I-FRAME-STREAM-INF:BANDWIDTH=42,RESOLUTION=640x360,URI="iframes.m3u8"
`;
  assert.deepEqual(parseVideoMaster(manifest, "https://example.test/master.m3u8"), []);
  assert.deepEqual(parseVideoMaster("#EXTM3U\n#EXTINF:4,\nsegment.ts\n", "https://example.test/index.m3u8"), []);
  assert.deepEqual(parseVideoMaster("<html>upstream error</html>", "https://example.test/master.m3u8"), []);
  assert.deepEqual(parseVideoMaster("x".repeat(1_000_001), "https://example.test/master.m3u8"), []);
});

test("a rejected URI consumes its rendition metadata so an unpaired URI cannot appear as a quality choice", () => {
  const manifest = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360
low.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=1500000,RESOLUTION=1280x720
invalid\\path.m3u8
unpaired.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=3600000,RESOLUTION=1920x1080
high.m3u8
`;
  const variants = parseVideoMaster(manifest, "https://example.test/film/master.m3u8");
  assert.deepEqual(variants.map(({ url }) => url), [
    "https://example.test/film/low.m3u8",
    "https://example.test/film/high.m3u8",
  ]);
  assert.deepEqual(videoResolutionChoices(variants).map(({ label }) => label), ["1080p", "360p"]);
});
