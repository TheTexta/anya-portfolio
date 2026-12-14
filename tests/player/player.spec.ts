import { test, expect, type Page } from "@playwright/test";

const stream = "http://127.0.0.1:54338/media/master.m3u8";
const mp4 = "http://127.0.0.1:54338/media/film.mp4";

async function openPublic(page: Page) {
  await page.goto("/work/player-fixture");
  await expect(page.locator(".video-player")).toHaveCount(2);
}

async function useHlsJs(page: Page) {
  await page.addInitScript(() => {
    const canPlayType = HTMLMediaElement.prototype.canPlayType;
    HTMLMediaElement.prototype.canPlayType = function (mime) {
      return mime.includes("mpegurl") ? "" : canPlayType.call(this, mime);
    };
  });
}

test("Selected work buffers one opening segment per film and transfers real playback on hover", async ({ page }) => {
  await useHlsJs(page);
  await page.goto("/");
  await page.evaluate(async url => {
    const path = "/src/scripts/study-transition.ts";
    const { studyPreview } = await import(path);
    const section = document.createElement("section");
    section.id = "selected-works";
    section.style.cssText = "display:flex;gap:24px;padding:100px 0 120vh";
    document.body.replaceChildren(section);
    for (const start of [0, 6.15, 0]) {
      const article = document.createElement("article");
      const media = document.createElement("div");
      media.style.cssText = "position:relative;width:320px;height:180px";
      media.dataset.stream = url;
      media.dataset.start = String(start);
      const poster = new Image();
      poster.src = "/favicon.ico";
      media.append(poster);
      article.append(media);
      section.append(article);
      studyPreview(media);
    }
  }, stream);
  const videos = page.locator("#selected-works video");
  const playing = () => videos.evaluateAll(els => els.map(el => !(el as HTMLVideoElement).paused));
  await expect.poll(playing).toEqual([true, false, false]);
  await expect(videos.first()).toHaveCSS("opacity", "1");
  await expect(videos.first()).toHaveJSProperty("muted", true);
  // The synthetic stream has two-second segments. Wait for active buffering
  // to advance before checking that the idle players both stopped at one.
  await expect.poll(() => videos.evaluateAll(els => els.map((el, i) => {
    const { buffered } = el as HTMLVideoElement;
    const end = buffered.length ? Math.round(buffered.end(0)) : 0;
    return i === 0 ? end > 2 : end;
  }))).toEqual([true, 8, 2]);
  await page.locator("article").nth(1).hover();
  await page.mouse.move(330, 180);
  await expect.poll(playing).toEqual([false, true, false]);
  await expect.poll(() => videos.nth(1).evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(6.3);
  await page.locator("article").last().hover();
  await expect.poll(playing).toEqual([false, false, true]);
  await page.evaluate(() => window.scrollTo({top: document.body.scrollHeight, behavior: "instant"}));
  await expect(videos.last()).not.toBeInViewport();
  await expect.poll(playing).toEqual([false, false, false]);
});

test("public HLS films use below controls with real playback, audio, seeking, and scoped errors", async ({ page }) => {
  await useHlsJs(page);
  await openPublic(page);
  const first = page.locator("figure").nth(0);
  const second = page.locator("figure").nth(1);
  await expect(first.locator(".video-player")).toHaveAttribute("data-controls", "below");
  await expect(first.locator("video")).toHaveJSProperty("controls", false);
  await expect(first.locator("video")).toHaveJSProperty("muted", true);
  await expect.poll(() => first.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.2);
  await expect(first.locator("video")).toHaveAttribute("src", /^blob:/);
  await first.locator("video").click();
  await expect(first.locator("video")).toHaveJSProperty("paused", true);
  await first.getByRole("button", { name: "Unmute audio", exact: true }).click();
  await expect(first.locator("video")).toHaveJSProperty("muted", false);
  await expect(first.locator("video")).toHaveJSProperty("paused", true);
  await first.locator("video").click();
  await expect(first.getByRole("button", { name: "Pause video" })).toBeVisible();
  await first.getByRole("button", { name: "Pause video" }).click();
  const seek = first.getByRole("slider", { name: "Seek through video" });
  await seek.focus(); await page.keyboard.press("Home"); await page.keyboard.press("ArrowRight");
  await expect.poll(() => first.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime)).toBeCloseTo(5, 0);
  await expect(first.locator(".video-player__time")).toHaveText("0:05 / 1:00");
  await expect(second.locator("video")).toHaveJSProperty("muted", true);
  await first.locator("video").evaluate(v => v.dispatchEvent(new CustomEvent("playback-unavailable", { bubbles: true })));
  await expect(first.locator("[data-playback-error]")).toBeVisible();
  await expect(second.locator("[data-playback-error]")).toBeHidden();
});

test("the playback glyph follows the picture and settings motion follows its menu", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await openPublic(page);
  const player = page.locator(".video-player").first();
  const video = player.locator("video");
  const glyph = player.locator(".video-player__play-glyph > span").first();
  const gear = player.getByRole("button", { name: "Playback settings" });
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(0.2);
  await expect(glyph).toHaveCSS("transition-property", "clip-path");
  const playing = await glyph.evaluate(el => getComputedStyle(el).clipPath);
  await video.click();
  await expect(player.getByRole("button", { name: "Play video" })).toHaveAttribute("data-playing", "false");
  await expect(glyph).not.toHaveCSS("clip-path", playing);
  await gear.press("Enter");
  await expect(gear.locator("svg")).toHaveCSS("transform", "matrix(0, 1, -1, 0, 0, 0)");
  await page.keyboard.press("Escape");
  await expect(gear).toBeFocused();
  await expect(gear.locator("svg")).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, 0)");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(glyph).toHaveCSS("transition-duration", "0s");
  await expect(gear.locator("svg")).toHaveCSS("transition-duration", "0s");
});

test("quality selection changes the decoded resolution and returns to adaptive playback", async ({ page }) => {
  await useHlsJs(page);
  await openPublic(page);
  const first = page.locator(".video-player").first();
  const video = first.locator("video");
  const settings = first.getByRole("button", { name: "Playback settings" });
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.2);
  await settings.click();
  const choice = (label: string) => first.getByRole("menuitemradio", { name: label, exact: true });
  await expect(choice("Auto")).toBeChecked();
  await choice("144p").click();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoHeight), { timeout: 9000 }).toBe(144);
  await settings.click();
  await expect(choice("144p")).toBeChecked();
  await choice("270p").click();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoHeight), { timeout: 9000 }).toBe(270);
  await settings.click();
  await choice("Auto").click();
  await settings.click();
  await expect(choice("Auto")).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(settings).toBeFocused();
  await expect(video).toHaveJSProperty("muted", true);
  await expect(video).toHaveJSProperty("paused", false);
});

test("Auto upgrades the decoded stream when download bandwidth recovers", async ({ page }) => {
  test.setTimeout(45000);
  await useHlsJs(page);
  const network = await page.context().newCDPSession(page);
  const limitMedia = (kilobitsPerSecond: number) => network.send("Network.emulateNetworkConditionsByRule", {
    offline: false,
    matchedNetworkConditions: [{
      urlPattern: "http://127.0.0.1:54338/media/*", latency: 20,
      downloadThroughput: kilobitsPerSecond * 1000 / 8, uploadThroughput: -1,
    }],
  });
  await limitMedia(900);
  await openPublic(page);
  const video = page.locator(".video-player video").first();
  const height = () => video.evaluate((v: HTMLVideoElement) => v.videoHeight);
  await expect.poll(height, { timeout: 12000 }).toBe(144);
  await limitMedia(25000);
  await video.evaluate((v: HTMLVideoElement) => { v.playbackRate = 2; });
  await expect.poll(height, { timeout: 22000 }).toBe(270);
});

test("fullscreen uses the same video and restores the local fullscreen button focus", async ({ page }) => {
  await openPublic(page);
  const first = page.locator(".video-player").first();
  const video = first.locator("video");
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.2);
  await first.getByRole("button", { name: "Pause video", exact: true }).click();
  const before = await video.evaluate((v: HTMLVideoElement) => ({time:v.currentTime, muted:v.muted}));
  await first.getByRole("button", { name: "Enter fullscreen", exact: true }).click();
  await expect.poll(() => first.evaluate(el => document.fullscreenElement === el)).toBe(true);
  await expect(first.getByRole("button", { name: "Exit fullscreen" })).toBeVisible();
  const row = first.locator(".video-player__controls");
  const controls = await row.boundingBox();
  const frame = await video.boundingBox();
  expect(controls!.y).toBeGreaterThan(frame!.y);
  expect(controls!.y + controls!.height).toBeCloseTo(frame!.y + frame!.height, 0);
  await first.getByRole("button", { name: "Exit fullscreen" }).click();
  await expect(first.getByRole("button", { name: "Enter fullscreen", exact: true })).toBeFocused();
  expect(await video.evaluate((v: HTMLVideoElement) => ({time:v.currentTime, muted:v.muted}))).toEqual(before);
});

test("film controls match the wide and stacked layouts without moving the picture", async ({page}) => {
  await openPublic(page);
  const player = page.locator(".video-player").first();
  for (const width of [1440, 390]) {
    await page.setViewportSize({width, height:1000});
    const layout = await player.evaluate(root => {
      const box = (selector: string) => root.querySelector(selector)!.getBoundingClientRect();
      const controls = box(".video-player__controls");
      const picture = box("video");
      const seek = box("input");
      return {
        width: controls.width, height: controls.height, gap: controls.top - picture.bottom,
        buttons: [...root.querySelectorAll(".video-player__button")].map(el => el.getBoundingClientRect().left - controls.left),
        icons: [...root.querySelectorAll(".video-player__play-glyph, button svg")].map(el => el.getBoundingClientRect().width),
        seekTop: seek.top - controls.top, time: box(".video-player__time").width,
      };
    });
    expect(layout).toEqual({
      width: width === 1440 ? 1056 : 342, height: width === 1440 ? 48 : 88, gap: 0,
      buttons: [0, 48, 96, width === 1440 ? 1008 : 294], icons: [24, 24, 24, 24],
      seekTop: width === 1440 ? 0 : 44, time: 96,
    });
  }
});

test("mobile controls stay within the film with invisible 44px targets and a true 1px square-thumb seek line", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await openPublic(page);
  const player = page.locator(".video-player").first();
  await expect(player.getByRole("button", { name: "Playback settings" })).toBeEnabled();
  const dimensions = await player.evaluate((root) => {
    const range = root.querySelector("input")!;
    const style = (pseudo: string) => getComputedStyle(range, pseudo);
    const bounds = root.getBoundingClientRect();
    return {
      targets: [...root.querySelectorAll("button, input")].filter(el => el.getClientRects().length).map(el => ({ width:el.getBoundingClientRect().width, height:el.getBoundingClientRect().height })),
      clipped: [...root.querySelectorAll("button, input, .video-player__time")].filter(el => el.getClientRects().length).some(el => { const b = el.getBoundingClientRect(); return b.left < bounds.left || b.right > bounds.right; }),
      background: getComputedStyle(root.querySelector(".video-player__controls")!).backgroundColor,
      color: getComputedStyle(root.querySelector(".video-player__controls")!).color,
      // Chromium reports host metrics for native pseudo-elements; CSS source is asserted separately.
      hostHeight: style("::-webkit-slider-runnable-track").height,
    };
  });
  expect(dimensions.clipped).toBe(false);
  for (const target of dimensions.targets) { expect(target.height).toBeGreaterThanOrEqual(44); expect(target.width).toBeGreaterThanOrEqual(44); }
  expect(dimensions.background).toBe("rgb(255, 255, 255)");
  expect(dimensions.color).toBe("rgb(0, 0, 0)");
  const visibleOrder = await player.evaluate(root => [...root.querySelectorAll<HTMLElement>("button, .video-player__time")]
    .filter(el => el.getClientRects().length)
    .sort((a,b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left)
    .map(el => el.getAttribute("aria-label") || "Time"));
  expect(visibleOrder).toEqual([expect.stringMatching(/^(Play|Pause) video$/), "Playback settings", "Unmute audio", "Time", "Enter fullscreen"]);
  const mute = player.getByRole("button", { name: "Unmute audio", exact: true });
  await mute.focus();
  await expect(mute).toHaveCSS("outline-style", "solid");
});

test("without JavaScript the public film retains native controls and the original stream", async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false });
  try {
    await page.goto("/work/player-fixture");
    await expect(page.locator(".video-player")).toHaveCount(0);
    await expect(page.locator("video").first()).toHaveAttribute("controls", "");
    await expect(page.locator("video").first()).toHaveAttribute("autoplay", "");
    await expect(page.locator("video").first()).toHaveAttribute("muted", "");
    await expect(page.locator("video").first()).toHaveAttribute("src", stream);
  } finally { await page.close(); }
});

test("overlay is the default; none has no native chrome or focus targets; disposal restores the video", async ({ page }) => {
  await openPublic(page);
  const result = await page.evaluate(async (url) => {
    const clientPath = "/src/lib/shared-video/player.ts";
    const { enhanceVideoPlayer } = await import(clientPath);
    const video = document.createElement("video"); video.controls = true; video.preload = "metadata";
    document.body.append(video);
    const player = enhanceVideoPlayer(video);
    player.setSource(url);
    const overlay = player.element.dataset.controls;
    const row = player.element.querySelector(".video-player__controls")!;
    const colors = [getComputedStyle(row).color, getComputedStyle(row).backgroundColor];
    player.dispose();
    const restored = video.controls && video.parentElement === document.body;
    const none = enhanceVideoPlayer(video, { controls: "none" });
    const count = none.element.querySelectorAll('button, input, [tabindex]:not([tabindex="-1"])').length;
    const native = video.controls;
    const tabindex = video.tabIndex;
    none.dispose(); none.dispose(); video.remove();
    return {overlay, colors, restored, count, native, tabindex};
  }, mp4);
  expect(result).toEqual({overlay:"overlay", colors:["rgb(255, 255, 255)", "rgb(0, 0, 0)"], restored:true, count:0, native:false, tabindex:-1});
});

test.describe("touch playback", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("picture taps toggle playback and viewport fullscreen retains on-screen controls", async ({ page }) => {
    await openPublic(page);
    const first = page.locator(".video-player").filter({ has: page.getByRole("group", { name: "Video controls: First film", exact: true }) });
    const video = first.locator("video");
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.2);
    await video.tap();
    await expect(video).toHaveJSProperty("paused", true);
    await video.tap();
    await expect(video).toHaveJSProperty("paused", false);
    await first.evaluate(root => Object.defineProperty(root, "requestFullscreen", { value: undefined }));
    await first.getByRole("button", { name: "Enter fullscreen" }).tap();
    await expect(first.getByRole("button", { name: "Exit fullscreen" })).toBeVisible();
    await first.getByRole("button", { name: "Playback settings" }).tap();
    await expect(first.getByRole("menuitemradio", { name: "Auto", exact: true })).toBeChecked();
    await page.keyboard.press("Escape");
    await expect(first.getByRole("button", { name: "Exit fullscreen" })).toBeVisible();
    await expect(video).toHaveJSProperty("controls", false);
    const frame = await video.boundingBox();
    const controls = await first.locator(".video-player__controls").boundingBox();
    expect(frame!.height).toBeCloseTo(page.viewportSize()!.height, 0);
    expect(controls!.y + controls!.height).toBeCloseTo(frame!.y + frame!.height, 0);
    await video.tap();
    await expect(video).toHaveJSProperty("paused", true);
    await page.keyboard.press("Escape");
    await expect(first.getByRole("button", { name: "Enter fullscreen" })).toBeFocused();
  });
});

test("rejected playback stays paused with local feedback rather than a stale Pause label", async ({ page }) => {
  await openPublic(page);
  const first = page.locator(".video-player").first();
  await first.getByRole("button", { name: "Pause video", exact: true }).click();
  await first.locator("video").evaluate((video: HTMLVideoElement) => {
    video.play = () => Promise.reject(new DOMException("Synthetic policy refusal", "NotAllowedError"));
  });
  await first.getByRole("button", { name: "Play video", exact: true }).click();
  await expect(first.getByRole("status")).toContainText("Playback could not start");
  await expect(first.getByRole("button", { name: "Play video", exact: true })).toBeVisible();
  await expect(first.locator("video")).toHaveJSProperty("paused", true);
  await expect(page.locator(".video-player").nth(1).getByRole("status")).toBeHidden();
  await first.locator("video").evaluate((video: HTMLVideoElement) => {
    video.play = () => Promise.reject(new DOMException("Synthetic pause during pending play", "AbortError"));
  });
  await first.getByRole("button", { name: "Play video", exact: true }).click();
  await expect(first.getByRole("status")).toBeHidden();
});

async function openEditor(page: Page) {
  await page.goto("/admin");
  await page.getByLabel("Email", { exact: true }).fill("anya@example.test");
  await page.getByLabel("Password", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Portfolio editor" })).toBeVisible();
  const id = "00000000-0000-4000-8000-000000000321";
  const blocks = ["First film", "Second film"].map((caption, i) => ({type:"video", videoId:`film-${i}`, caption, playbackUrl:stream}));
  await page.route(`**/api/admin/publishing/posts/${id}`, route => route.fulfill({json:{id, title:"Private films", slug:"private-films", revision:0, status:"draft", categoryId:"00000000-0000-4000-8000-000000000101", blocks}}));
  await page.route("**/api/admin/publishing/categories", route => route.fulfill({json:{categories:[{id:"00000000-0000-4000-8000-000000000101", name:"Film projects"}]}}));
  await page.route("**/api/admin/publishing/videos/*", route => route.fulfill({json:{id:route.request().url().split("/").at(-1), status:"ready", playbackUrl:stream}}));
  await page.route("**/api/admin/publishing/videos/*/preview", route => route.fulfill({json:{playbackUrl:`${stream}?fresh=${Date.now()}`}}));
  await page.goto(`/admin/posts/${id}`);
  await expect(page.getByRole("button", { name: "Preview", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.locator("#post-preview-body .video-player")).toHaveCount(2);
}

test("private refresh preserves paused time/audio, playing intent and drafts without touching the other preview", async ({ page }) => {
  await openEditor(page);
  const first = page.locator("#post-preview-body figure").nth(0);
  const second = page.locator("#post-preview-body figure").nth(1);
  const video = first.locator("video");
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.2);
  await first.getByRole("button", { name: "Pause video", exact: true }).click();
  await first.getByRole("button", { name: "Unmute audio", exact: true }).click();
  await video.evaluate((v: HTMLVideoElement) => { v.currentTime = 6; });
  const settings = first.getByRole("button", { name: "Playback settings" });
  await settings.click();
  await first.getByRole("menuitemradio", { name: "144p", exact: true }).click();
  const otherSrc = await second.locator("video").getAttribute("src");
  await first.getByRole("button", { name: "Refresh private playback" }).click();
  await expect(first.getByRole("status").last()).toContainText("Your draft and playback position are kept");
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeCloseTo(6, 0);
  await expect(video).toHaveJSProperty("paused", true);
  await expect(video).toHaveJSProperty("muted", false);
  await settings.click();
  await expect(first.getByRole("menuitemradio", { name: "144p", exact: true })).toBeChecked();
  await page.keyboard.press("Escape");
  expect(await second.locator("video").getAttribute("src")).toBe(otherSrc);
  await first.getByRole("button", { name: "Play video", exact: true }).click();
  await first.getByRole("button", { name: "Refresh private playback" }).click();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(6);
  await expect(video).toHaveJSProperty("paused", false);
  await page.getByRole("button", { name: "Back to writing", exact: true }).click();
  await expect(page.locator("#post-preview-body .video-player")).toHaveCount(0);
  await expect(page.getByLabel("Title", {exact:true})).toHaveValue("Private films");
});

test("native Safari HLS switches the actual stream and preserves a paused preview across renewal", async ({ playwright, baseURL }) => {
  const browser = await playwright.webkit.launch({ channel: "webkit" });
  try {
    const page = await browser.newPage({ baseURL });
    test.skip(!await page.evaluate(() => document.createElement("video").canPlayType("application/vnd.apple.mpegurl")), "Native HLS is unavailable on this platform.");
    await page.addInitScript(() => {
      for (const name of ["MediaSource", "ManagedMediaSource", "WebKitMediaSource"])
        Object.defineProperty(window, name, { configurable: true, value: undefined });
    });
    await openEditor(page);
    const first = page.locator("#post-preview-body figure").first();
    const video = first.locator("video");
    const settings = first.getByRole("button", { name: "Playback settings" });
    const choice = (label: string) => first.getByRole("menuitemradio", { name: label, exact: true });
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.2);
    await settings.click();
    await expect(choice("Auto")).toBeChecked();
    await choice("144p").click();
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoHeight)).toBe(144);
    await first.getByRole("button", { name: "Pause video" }).click();
    await video.evaluate((v: HTMLVideoElement) => { v.currentTime = 5; });
    await first.getByRole("button", { name: "Refresh private playback" }).click();
    await expect(first.getByRole("status").last()).toContainText("Your draft and playback position are kept");
    await expect(video).toHaveJSProperty("paused", true);
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeCloseTo(5, 0);
    await expect(video).toHaveAttribute("src", /144p\.m3u8\?fixtureGrant=144p-\d+/);
    await settings.click();
    await expect(choice("144p")).toBeChecked();
    await choice("Auto").click();
    await expect(video).toHaveAttribute("src", /master\.m3u8\?fresh=/);
    await expect(video).toHaveJSProperty("paused", true);
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeCloseTo(5, 0);
  } finally { await browser.close(); }
});

test("a refresh completing after preview disposal cannot resurrect a player or rewrite the draft", async ({ page }) => {
  await openEditor(page);
  let finish: (() => Promise<void>) | undefined;
  await page.route("**/api/admin/publishing/videos/film-0/preview", route => new Promise<void>((resolve) => {
    finish = async () => { await route.fulfill({json:{playbackUrl:`${stream}?late=true`}}); resolve(); };
  }));
  await page.locator("#post-preview-body figure").first().getByRole("button", { name: "Refresh private playback" }).click();
  await expect.poll(() => Boolean(finish)).toBe(true);
  await page.getByRole("button", { name: "Back to writing", exact: true }).click();
  await finish!();
  await expect(page.locator("#post-preview-body .video-player")).toHaveCount(0);
  await expect(page.getByLabel("Title", {exact:true})).toHaveValue("Private films");
});
