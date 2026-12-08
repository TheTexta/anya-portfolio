import { test, expect } from "@playwright/test";

test("real hls.js ABR moves up/down independently of picture size; manual switching keeps playback state", async ({ page }) => {
  const ladder = "http://127.0.0.1:54338/media/master.m3u8?ladder=1";
  await page.route("**/src/lib/video-playback.ts*", async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/import\("[^"]*hls[^"]*"\)/g, 'import("/tests/player/quality-real-hls.ts")');
    await route.fulfill({ response, body });
  });
  // Variants deliberately share synthetic bytes. This checks the real engine's
  // resolution metadata, requests and estimator, not visual encoding quality.
  await page.route(ladder, route => route.fulfill({ contentType: "application/vnd.apple.mpegurl", headers: { "Access-Control-Allow-Origin": "*" }, body: `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360,CODECS="avc1.42c01e,mp4a.40.2"
master.m3u8?variant=360
#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1280x720,CODECS="avc1.42c01e,mp4a.40.2"
master.m3u8?variant=720
#EXT-X-STREAM-INF:BANDWIDTH=5000000,RESOLUTION=1920x1080,CODECS="avc1.42c01e,mp4a.40.2"
master.m3u8?variant=1080
` }));
  const requested: string[] = [];
  page.on("request", request => { if (request.url().includes("?variant=")) requested.push(request.url()); });
  await page.goto("/");
  const result = await page.evaluate(async (url) => {
    const adapterPath = "/src/lib/video-playback.ts", enginePath = "/tests/player/quality-real-hls.ts";
    const { attachVideoPlayback } = await import(adapterPath);
    const video = document.createElement("video");
    video.width = 80; video.height = 45; video.preload = "metadata"; video.muted = true;
    document.body.append(video);
    let select: (id: string) => void = () => {};
    let choices: { id: string; label: string }[] = [];
    let dispose = () => {};
    await new Promise<void>(resolve => {
      dispose = attachVideoPlayback(video, url, { setChoices(values: typeof choices, callback: typeof select) {
        choices = values; select = callback; select("auto"); resolve();
      } });
    });
    const { instances } = await import(enginePath);
    const hls = instances.at(-1);
    const automatic = hls.autoLevelEnabled;
    select("1920x1080");
    const manual = { enabled: hls.autoLevelEnabled, level: hls.nextLoadLevel };
    await video.play();
    await new Promise<void>(resolve => {
      if (video.currentTime > .1) resolve();
      else video.addEventListener("timeupdate", () => resolve(), { once: true });
    });
    select("auto");
    const estimate = (bitsPerSecond: number) => {
      hls.bandwidthEstimate = bitsPerSecond;
      // A reset alone is unsampled startup bandwidth. Feed a measured transfer
      // into the real EWMA so this exercises ongoing ABR, not first-level cache.
      hls.abrController.bwEstimator.sample(1000, bitsPerSecond / 8);
      // Read the bandwidth decision, not a pending one-fragment forced switch.
      return hls.abrController.getNextABRAutoLevel();
    };
    const slow = estimate(100_000);
    const fast = estimate(30_000_000);
    const slowAgain = estimate(100_000);
    video.pause(); video.currentTime = 5; video.muted = false; video.volume = .4;
    const before = { src: video.src, time: video.currentTime, paused: video.paused, muted: video.muted, volume: video.volume };
    select("640x360");
    const lowLevel = hls.nextLoadLevel;
    select("auto");
    const after = { src: video.src, time: video.currentTime, paused: video.paused, muted: video.muted, volume: video.volume };
    const backToAuto = hls.autoLevelEnabled;
    dispose();
    return { choices, automatic, slow, fast, slowAgain, manual, lowLevel, before, after, backToAuto };
  }, ladder);
  expect(result.choices).toEqual([
    { id: "auto", label: "Auto" }, { id: "1920x1080", label: "1080p" },
    { id: "1280x720", label: "720p" }, { id: "640x360", label: "360p" },
  ]);
  expect(result.automatic).toBe(true);
  expect([result.slow, result.fast, result.slowAgain]).toEqual([0, 2, 0]);
  expect(result.manual).toEqual({ enabled: false, level: 2 });
  expect(result.lowLevel).toBe(0);
  expect(result.backToAuto).toBe(true);
  expect(result.before).toEqual(result.after);
  expect(result.after).toMatchObject({ time: 5, paused: true, muted: false, volume: .4 });
  expect(requested.some(url => url.endsWith("?variant=1080"))).toBe(true);
});
