import { test, expect, type Page } from "@playwright/test";

const origin = process.env.QUALITY_ADAPTER_ORIGIN || "http://127.0.0.1:4338";
const master = `${origin}/quality/master.m3u8?signature=master-old`;
const low = `${origin}/quality/v640/index.m3u8?signature=variant-low`;
const high = `${origin}/quality/v1920/index.m3u8?signature=variant-high`;
const manifest = `#EXTM3U
#EXT-X-STREAM-INF:BANDWIDTH=1168000,RESOLUTION=640x360,CODECS="avc1.640028,mp4a.40.2"
${low}
#EXT-X-STREAM-INF:BANDWIDTH=6628000,RESOLUTION=1920x1080,CODECS="avc1.640028,mp4a.40.2"
${high}
`;

async function setup(page: Page) {
  await page.route("**/src/lib/video-playback.ts*", async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace(/import\("[^"]*hls[^"]*"\)/g, 'import("/tests/player/quality-fixture.ts")');
    await route.fulfill({ response, body });
  });
  await page.route("**/quality/master.m3u8?*", route => route.fulfill({ contentType: "application/vnd.apple.mpegurl", body: manifest }));
  await page.goto("/");
}

test("MSE defaults to uncapped ABR; manual selects real highest-bitrate levels without source resets", async ({ page }) => {
  await setup(page);
  const result = await page.evaluate(async (url) => {
    const fixturePath = "/tests/player/quality-fixture.ts", adapterPath = "/src/lib/video-playback.ts";
    const { fixture, fakeVideo } = await import(fixturePath);
    const { attachVideoPlayback } = await import(adapterPath);
    const { video, state } = fakeVideo();
    let select: (id: string) => void = () => {};
    let choices: { id: string; label: string }[] = [];
    let dispose = () => {};
    await new Promise<void>(resolve => {
      dispose = attachVideoPlayback(video, url, { setChoices(values: typeof choices, callback: typeof select) {
        choices = values; select = callback; select("auto"); resolve();
      } });
    });
    const player = fixture.players.at(-1);
    const automatic = { level: player.nextLevel, starts: [...player.starts], config: player.config };
    select("1920x1080");
    const manual = player.nextLevel;
    select("640x360");
    const low = player.nextLevel;
    select("auto");
    const back = player.nextLevel;
    select("not-an-actual-level");
    const unchanged = { time: video.currentTime, muted: video.muted, volume: video.volume, paused: video.paused, urls: [...state.urls], loads: state.loads, plays: state.plays };
    dispose(); dispose();
    select("640x360");
    const stale = player.nextLevel;
    return { choices, automatic, manual, low, back, stale, unchanged, destroyed: player.destroyed };
  }, master);
  expect(result.choices).toEqual([
    { id: "1920x1080", label: "1080p" },
    { id: "1280x720", label: "720p" },
    { id: "640x360", label: "360p" },
  ]);
  expect(result.automatic).toMatchObject({ level: -1, starts: [-1], config: { capLevelToPlayerSize: false, startLevel: -1 } });
  expect([result.manual, result.low, result.back, result.stale]).toEqual([3, 0, -1, -1]);
  expect(result.unchanged).toEqual({ time: 12, muted: false, volume: .35, paused: true, urls: [], loads: 0, plays: 0 });
  expect(result.destroyed).toBe(true);
});

test("PLAYER-018: project startup survives MSE detachment before native metadata", async ({page}) => {
  await setup(page);
  const result = await page.evaluate(async url => {
    const fixturePath = "/tests/player/quality-fixture.ts", adapterPath = "/src/lib/video-playback.ts";
    const { fixture, fakeVideo } = await import(fixturePath);
    const { attachVideoPlayback } = await import(adapterPath);
    const {video, state} = fakeVideo();
    video.canPlayType = () => "probably";
    state.ready = 0;
    state.time = 0;
    await video.play();
    let dispose = () => {};
    await new Promise<void>(resolve => {
      dispose = attachVideoPlayback(video, url, {setChoices: () => resolve()}, "project");
    });
    const hls = fixture.players.at(-1);
    hls.destroy = () => video.pause();
    hls.emit("error", {fatal:true});
    await Promise.resolve();
    const playback = {paused:video.paused, source:video.src, failures:state.failures};
    dispose();
    return playback;
  }, master);
  expect(result).toEqual({paused:false, source:master, failures:0});
});

test("MEDIA-020: pausing the first native load before metadata retains the authored start", async ({ page }) => {
  await setup(page);
  const result = await page.evaluate(async url => {
    const fixturePath = "/tests/player/quality-fixture.ts", adapterPath = "/src/lib/video-playback.ts";
    const { fixture, fakeVideo } = await import(fixturePath);
    const { attachVideoPlayback } = await import(adapterPath);
    fixture.native = true;
    const { video, state, metadata } = fakeVideo();
    video.dataset.start = "6.15";
    video.poster = "/poster.jpg";
    state.time = 0;
    state.ready = 0;
    state.holdMetadata = true;
    await video.play();
    const attached = new Promise<void>(resolve => video.addEventListener("play", () => resolve(), { once: true }));
    const dispose = attachVideoPlayback(video, url, undefined, "project");
    await attached;
    await Promise.resolve();
    video.pause();
    metadata();
    const playback = { paused: video.paused, time: video.currentTime };
    dispose();
    return playback;
  }, master);
  expect(result).toEqual({ paused: true, time: 6.15 });
});

test("native manual uses independently signed variants; paused rapid switches preserve time and audio", async ({ page }) => {
  await setup(page);
  const result = await page.evaluate(async (url) => {
    const fixturePath = "/tests/player/quality-fixture.ts", adapterPath = "/src/lib/video-playback.ts";
    const { fixture, fakeVideo } = await import(fixturePath);
    fixture.native = true;
    const { attachVideoPlayback } = await import(adapterPath);
    const { video, state, metadata } = fakeVideo();
    let select: (id: string) => void = () => {};
    let dispose = () => {};
    await new Promise<void>(resolve => {
      dispose = attachVideoPlayback(video, url, { setChoices(_values: unknown, callback: typeof select) { select = callback; select("auto"); resolve(); } });
    });
    state.time = 12; state.holdMetadata = true; state.rejectEarlySeek = true;
    select("640x360");
    select("1920x1080");
    metadata();
    const manual = { src: video.src, time: video.currentTime, paused: video.paused, plays: state.plays, muted: video.muted, volume: video.volume };
    select("auto"); metadata();
    const auto = { src: video.src, time: video.currentTime, paused: video.paused, plays: state.plays };
    const urls = [...state.urls];
    dispose(); select("640x360");
    return { manual, auto, urls, afterDispose: state.urls, players: fixture.players.length };
  }, master);
  expect(result.manual).toEqual({ src: high, time: 12, paused: true, plays: 0, muted: false, volume: .35 });
  expect(result.auto).toEqual({ src: master, time: 12, paused: true, plays: 0 });
  expect(result.urls).toEqual([master, low, high, master]);
  expect(result.afterDispose).toEqual(result.urls);
  expect(result.players).toBe(0);
});

for (const [playing, recoverMse] of [[false, false], [true, false], [true, true]]) {
  test(`native renewal during an unfinished ${playing ? "playing" : "paused"} quality switch retains intended state${recoverMse ? " on MSE recovery" : ""}`, async ({ page }) => {
    await setup(page);
    const result = await page.evaluate(async ({ url, playing, recoverMse }) => {
      const fixturePath = "/tests/player/quality-fixture.ts", adapterPath = "/src/lib/video-playback.ts";
      const { fixture, fakeVideo } = await import(fixturePath);
      fixture.native = true;
      const { attachVideoPlayback } = await import(adapterPath);
      const { video, state, metadata } = fakeVideo();
      let select: (id: string) => void = () => {};
      let dispose = () => {};
      const host = { setChoices(_values: unknown, callback: typeof select) { select = callback; select("auto"); } };
      await new Promise<void>(resolve => {
        dispose = attachVideoPlayback(video, url, { setChoices(values: unknown, callback: typeof select) { host.setChoices(values, callback); resolve(); } });
      });
      state.time = 27; state.holdMetadata = true; state.rejectEarlySeek = true;
      if (playing) await video.play();
      select("640x360");
      // Simulate a host renewal snapshot taken before the old variant's metadata.
      dispose();
      video.addEventListener("loadedmetadata", () => { state.time = 0; video.pause(); }, { once: true });
      const renewed = `${url}&renewed=1`;
      fixture.native = !recoverMse;
      dispose = attachVideoPlayback(video, renewed, host);
      await new Promise(resolve => setTimeout(resolve, 30));
      metadata();
      await Promise.resolve();
      const result = { time: video.currentTime, paused: video.paused, src: video.src, muted: video.muted, volume: video.volume };
      dispose();
      return result;
    }, { url: master, playing, recoverMse });
    expect(result).toEqual({ time: 27, paused: !playing, src: recoverMse ? low : `${master}&renewed=1`, muted: false, volume: .35 });
  });
}

test("optional menu and native metadata failures do not break HLS; disposed imports cannot attach", async ({ page }) => {
  await setup(page);
  await page.route("**/quality/master.m3u8?signature=broken", route => route.fulfill({ status: 403 }));
  const result = await page.evaluate(async (url) => {
    const fixturePath = "/tests/player/quality-fixture.ts", adapterPath = "/src/lib/video-playback.ts";
    const { fixture, fakeVideo } = await import(fixturePath);
    const { attachVideoPlayback } = await import(adapterPath);
    const first = fakeVideo();
    const disposeFirst = attachVideoPlayback(first.video, url, { setChoices() { throw new Error("Optional UI failed"); } });
    await new Promise(resolve => setTimeout(resolve, 30));
    const starts = fixture.players.at(-1).starts.length;
    disposeFirst();
    const second = fakeVideo();
    const count = fixture.players.length;
    const disposeSecond = attachVideoPlayback(second.video, url);
    disposeSecond();
    await new Promise(resolve => setTimeout(resolve, 30));
    const noLateAttach = fixture.players.length === count;
    fixture.native = true;
    const third = fakeVideo();
    const broken = url.replace("master-old", "broken");
    const disposeThird = attachVideoPlayback(third.video, broken, { setChoices() { throw new Error("Unexpected choices"); } });
    await new Promise(resolve => setTimeout(resolve, 50));
    const native = { src: third.video.src, failures: third.state.failures };
    disposeThird();
    return { starts, failures: first.state.failures, noLateAttach, native };
  }, master);
  expect(result).toEqual({ starts: 1, failures: 0, noLateAttach: true,
    native: { src: master.replace("master-old", "broken"), failures: 0 } });
});

test("a pause during native switching is respected; stale fetch and play promises cannot affect the replacement", async ({ page }) => {
  await setup(page);
  const result = await page.evaluate(async (url) => {
    const fixturePath = "/tests/player/quality-fixture.ts", adapterPath = "/src/lib/video-playback.ts";
    const { fixture, fakeVideo } = await import(fixturePath);
    fixture.native = true;
    const { attachVideoPlayback } = await import(adapterPath);
    const { video, state, metadata } = fakeVideo();
    let select: (id: string) => void = () => {};
    let dispose = () => {};
    await new Promise<void>(resolve => {
      dispose = attachVideoPlayback(video, url, { setChoices(_values: unknown, callback: typeof select) { select = callback; select("auto"); resolve(); } });
    });
    state.time = 19; state.holdMetadata = true;
    await video.play();
    let rejectPlay: (error: Error) => void = () => {};
    video.play = () => {
      state.plays++; state.paused = false; video.dispatchEvent(new Event("play"));
      return new Promise((_resolve, reject) => { rejectPlay = reject; });
    };
    select("640x360");
    await Promise.resolve(); // Drain the source load's own pause event.
    video.pause();
    const plays = state.plays;
    metadata();
    const paused = { time: video.currentTime, paused: video.paused, plays: state.plays === plays };
    dispose();
    const originalFetch = window.fetch;
    let completeFetch: (response: Response) => void = () => {};
    let fetched: () => void = () => {};
    const started = new Promise<void>(resolve => { fetched = resolve; });
    window.fetch = () => { fetched(); return new Promise(resolve => { completeFetch = resolve; }); };
    let menus = 0;
    const disposeReplacement = attachVideoPlayback(video, `${url}&replacement=1`, { setChoices() { menus++; } });
    await started;
    disposeReplacement();
    completeFetch(new Response("#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=640x360\nvariant.m3u8\n"));
    rejectPlay(new DOMException("Obsolete play", "AbortError"));
    await new Promise(resolve => setTimeout(resolve, 30));
    window.fetch = originalFetch;
    return { paused, menus, failures: state.failures };
  }, master);
  expect(result).toEqual({ paused: { time: 19, paused: true, plays: true }, menus: 0, failures: 0 });
});
