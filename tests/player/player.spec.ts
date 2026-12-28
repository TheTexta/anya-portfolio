import { test, expect, type Locator, type Page } from "@playwright/test";
import sharp from "sharp";

const media = `http://127.0.0.1:${process.env.PLAYER_FIXTURE_PORT ?? 54338}/media`;
const stream = `${media}/master.m3u8`;
const mp4 = `${media}/film.mp4`;

async function pausedFrame(video: Locator) {
  return sharp(await video.screenshot()).resize(12, 6, { fit: "fill" }).removeAlpha().raw().toBuffer();
}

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

test("MEDIA-020/021: a cropped upload starts after its leader but permits seeking back to zero", async ({page}) => {
  await useHlsJs(page);
  await page.goto("/work/cropped-film");
  const video = page.locator("video");
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(6.15);
  await page.getByRole("button", {name: "Pause video"}).click();
  await page.getByRole("slider").press("Home");
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !v.seeking && v.currentTime < .05)).toBe(true);
  for (const [width, height] of [[1440, 1000], [844, 390], [568, 320], [390, 844]] as const) {
    await page.setViewportSize({width, height});
    const picture = (await video.boundingBox())!;
    const controls = (await page.locator(".video-player__controls").boundingBox())!;
    expect(picture.width / picture.height).toBeCloseTo(1920 / 816, 2);
    expect(controls.y + controls.height).toBeLessThanOrEqual(height);
    expect((await page.locator("article > p").boundingBox())!.width).toEqual((await page.locator("figure").boundingBox())!.width);
  }
  await page.setViewportSize({width:844, height:390});
  const player = page.locator(".video-player");
  await player.getByRole("button", {name:"Enter fullscreen"}).click();
  await expect(video).toHaveCSS("object-fit", "contain");
  await expect(player).toHaveCSS("max-width", "none");
  await player.getByRole("button", {name:"Exit fullscreen"}).click();
  await expect(video).toHaveCSS("object-fit", "cover");
  await player.evaluate(root => Object.defineProperty(root, "requestFullscreen", { value: undefined }));
  await player.getByRole("button", {name:"Enter fullscreen"}).click();
  await expect(video).toHaveCSS("object-fit", "contain");
  await expect(player).toHaveCSS("width", "844px");
  await expect(video).toHaveCSS("height", "390px");
  await player.getByRole("button", {name:"Exit fullscreen"}).click();
  await expect(video).toHaveCSS("object-fit", "cover");
});

test("PLAYER-001: only the opening film autoplays with below controls, audio and seeking", async ({ page }) => {
  await useHlsJs(page);
  await openPublic(page);
  const first = page.locator("figure").nth(0);
  const second = page.locator("figure").nth(1);
  await expect(first.locator(".video-player")).toHaveAttribute("data-controls", "below");
  await expect(first.locator("video")).toHaveJSProperty("controls", false);
  await expect(first.locator("video")).toHaveJSProperty("muted", true);
  await expect.poll(() => first.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.2);
  await expect(first.locator("video")).toHaveAttribute("src", /^blob:/);
  await expect(second.locator("video")).toHaveJSProperty("paused", true);
  await expect(second.locator("video")).toHaveJSProperty("currentTime", 0);
  await first.locator("video").click();
  await expect(first.locator("video")).toHaveJSProperty("paused", true);
  await page.evaluate(() => window.scrollTo({ top: 1000, behavior: "instant" }));
  await expect(first.locator("video")).not.toBeInViewport();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect(first.locator("video")).toBeInViewport();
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
  await expect(second.locator("video")).toHaveJSProperty("muted", false);
});

for (const policy of ["reduced motion", "Save-Data", "Save-Data header", "text-led project"]) {
  test(`PLAYER-001/002: ${policy} leaves both films on posters until Play`, async ({ page }) => {
    await useHlsJs(page);
    if (policy === "reduced motion") await page.emulateMedia({ reducedMotion: "reduce" });
    if (policy === "Save-Data") {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "connection", { value: Object.assign(new EventTarget(), { saveData: true }) });
      });
    }
    if (policy === "Save-Data header") {
      await page.route("**/work/player-fixture", route =>
        route.continue({ headers: { ...route.request().headers(), "save-data": "on" } }));
    }
    const playlists: string[] = [];
    page.on("request", request => { if (request.url().includes(".m3u8")) playlists.push(request.url()); });
    const poster = page.waitForResponse(`${media}/poster.svg`);
    await page.goto(policy === "text-led project" ? "/work/text-led-film" : "/work/player-fixture");
    await expect(page.locator(".video-player")).toHaveCount(2);
    expect((await poster).ok()).toBe(true);
    const first = page.locator(".video-player").first();
    const video = first.locator("video");
    await expect(video).toHaveJSProperty("paused", true);
    await expect(video).toHaveJSProperty("currentTime", 0);
    expect(playlists).toEqual([]);
    await first.getByRole("button", { name: "Play video", exact: true }).click();
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.2);
    await expect(page.locator(".video-player video").nth(1)).toHaveJSProperty("paused", true);
  });
}

test("PLAYER-003/004: suspend, resume, supersede and preserve time across public films", async ({ page }) => {
  await useHlsJs(page);
  await page.setViewportSize({ width: 1440, height: 800 });
  await openPublic(page);
  const first = page.locator(".video-player").first();
  const second = page.locator(".video-player").last();
  const opening = first.locator("video");
  const later = second.locator("video");
  const time = () => opening.evaluate((v: HTMLVideoElement) => v.currentTime);
  const scroll = (y: number) => page.evaluate(top => window.scrollTo({ top, behavior: "instant" }), y);
  await expect.poll(time).toBeGreaterThan(.2);
  await scroll(1000);
  await expect(opening).toHaveJSProperty("paused", true);
  const suspendedAt = await time();
  await scroll(0);
  await expect.poll(time).toBeGreaterThan(suspendedAt);
  const setHidden = (hidden: boolean) => page.evaluate(value => {
    Object.defineProperty(document, "hidden", { configurable: true, value });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
  await setHidden(true);
  await expect(opening).toHaveJSProperty("paused", true);
  await setHidden(false);
  await expect(opening).toHaveJSProperty("paused", false);
  await first.getByRole("button", { name: "Unmute audio" }).click();

  await scroll(1000);
  await expect(opening).toHaveJSProperty("paused", true);
  const switchedAt = await time();
  await second.getByRole("button", { name: "Play video", exact: true }).click();
  await expect.poll(() => later.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.2);
  await expect(later).toHaveJSProperty("muted", false);
  await scroll(0);
  await expect(later).not.toBeInViewport();
  await expect(later).toHaveJSProperty("paused", true);
  await expect(opening).toHaveJSProperty("paused", true);
  expect(await time()).toBe(switchedAt);
  await first.getByRole("button", { name: "Play video", exact: true }).click();
  await expect.poll(time).toBeGreaterThan(switchedAt);
  await first.getByRole("button", { name: "Pause video" }).click();
  await setHidden(true);
  await setHidden(false);
  await expect(opening).toHaveJSProperty("paused", true);
  await page.goto("/work/text-led-film");
  await expect(page.locator(".video-player video").first()).toHaveJSProperty("muted", true);
});

test("PLAYER-004: starting a visible second film also pauses the still-visible first", async ({ page }) => {
  await useHlsJs(page);
  await openPublic(page);
  const first = page.locator(".video-player video").first();
  const second = page.locator(".video-player").last();
  await expect.poll(() => first.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.2);
  await page.evaluate(() => window.scrollTo({ top: 500, behavior: "instant" }));
  await expect(first).toBeInViewport();
  await expect(second.locator("video")).toBeInViewport();
  // Activate via the keyboard without Playwright scrolling the opening out of view.
  await second.getByRole("button", { name: "Play video", exact: true }).evaluate(button => button.focus({ preventScroll: true }));
  await page.keyboard.press("Space");
  await expect(first).toBeInViewport();
  await expect(first).toHaveJSProperty("paused", true);
  await expect.poll(() => second.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.2);
});

test("PLAYER-004: a delayed opening playlist cannot take playback back", async ({ page }) => {
  await useHlsJs(page);
  let release = () => {};
  const delay = new Promise<void>(resolve => { release = resolve; });
  await page.route(stream, async route => {
    await delay;
    await route.continue();
  });
  try {
    const requested = page.waitForRequest(stream);
    await openPublic(page);
    await requested;
    const first = page.locator(".video-player video").first();
    const second = page.locator(".video-player").last();
    await second.getByRole("button", { name: "Play video", exact: true }).click();
    await expect.poll(() => second.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.2);
    const loaded = page.waitForResponse(stream);
    release();
    expect((await loaded).ok()).toBe(true);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await expect(first).toBeInViewport();
    await expect(first).toHaveJSProperty("paused", true);
    await expect(first).toHaveJSProperty("currentTime", 0);
  } finally {
    release();
  }
});

test("PLAYER-005: the opening film ends at its final frame and stays ended", async ({ page }) => {
  await useHlsJs(page);
  await openPublic(page);
  const video = page.locator(".video-player video").first();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.2);
  await video.evaluate((v: HTMLVideoElement) => { v.currentTime = v.duration - .25; });
  await expect(video).toHaveJSProperty("ended", true);
  const finalTime = await video.evaluate((v: HTMLVideoElement) => v.currentTime);
  expect(finalTime).toBeCloseTo(60, 1);
  await page.evaluate(() => window.scrollTo({ top: 1000, behavior: "instant" }));
  await expect(video).not.toBeInViewport();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await expect(video).toBeInViewport();
  await expect(video).toHaveJSProperty("ended", true);
  await expect(video).toHaveJSProperty("currentTime", finalTime);
});

for (const recovery of ["Retry","Play video"]) {
test(`PLAYER-019: ${recovery} after a failed manifest still skips the opening leader`, async ({ page }) => {
  await useHlsJs(page);
  await page.route("**/master.m3u8", route => route.fulfill({status:404}));
  await page.goto("/work/cropped-film");
  const retry = page.getByRole("button", {name:"Retry"});
  await expect(retry).toBeVisible();
  await page.unroute("**/master.m3u8");
  const video = page.locator("video");
  await video.evaluate(v => v.addEventListener("playing", () => {
    v.dataset.firstTime = String((v as HTMLVideoElement).currentTime);
  }, {once:true}));
  await page.getByRole("button",{name:recovery,exact:true}).click();
  await expect.poll(() => video.getAttribute("data-first-time").then(Number)).toBeGreaterThanOrEqual(6.14);
  await expect(video).toHaveJSProperty("paused",false);
  await expect(retry).toBeHidden();
});
}

test("PLAYER-019: a film exposes one Retry and preserves its playhead and selected quality", async ({ page }) => {
  await useHlsJs(page);
  await openPublic(page);
  const first = page.locator(".video-player").first();
  const second = page.locator(".video-player").last();
  const video = first.locator("video");
  const settings = first.getByRole("button", { name: "Playback settings" });
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.2);
  await settings.click();
  await first.getByRole("menuitemradio", { name: "144p", exact: true }).click();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoHeight)).toBe(144);
  await video.evaluate((v: HTMLVideoElement) => { v.currentTime = 20; });
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !v.seeking && v.currentTime >= 20)).toBe(true);
  await video.evaluate(v => {
    for (let i = 0; i < 2; i++) v.dispatchEvent(new CustomEvent("playback-unavailable", { bubbles: true }));
  });
  const retry = first.getByRole("button", { name: /retry/i });
  await expect(retry).toHaveCount(1);
  await expect(retry).toBeVisible();
  await expect(second.getByRole("button", { name: /retry/i })).toBeHidden();
  await retry.click();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(21);
  await expect(video).toHaveJSProperty("paused", false);
  await expect(retry).toBeHidden();
  await settings.click();
  await expect(first.getByRole("menuitemradio", { name: "144p", exact: true })).toBeChecked();
});

test("PLAYER-016–018: delayed HLS fragments recover at the chosen position without a Retry", async ({ page }) => {
  await useHlsJs(page);
  let requested = false;
  let release = () => {};
  const delay = new Promise<void>(resolve => { release = resolve; });
  await page.route(/\/media\/(?:144|270)p2\d\.m4s$/, async route => {
    requested = true;
    await delay;
    await route.continue();
  });
  try {
    await openPublic(page);
    const first = page.locator(".video-player").first();
    const video = first.locator("video");
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.2);
    await video.evaluate((v: HTMLVideoElement) => { v.currentTime = 44; });
    await expect.poll(() => requested).toBe(true);
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => !v.paused && v.readyState < 3)).toBe(true);
    await expect(first.getByRole("button", { name: /retry/i })).toBeHidden();
    release();
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(44.2);
  } finally {
    release();
  }
});

test("the timeline previews a seek and shrinks the previous square once per gesture", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await openPublic(page);
  const player = page.locator(".video-player").first();
  const seek = player.getByRole("slider");
  const preview = player.locator(".video-player__preview");
  const previous = player.locator(".video-player__previous");
  await player.getByRole("button", { name: "Pause video" }).click();
  await expect(seek).toBeEnabled();
  await seek.press("Home");
  const { x, y, width, height } = (await seek.boundingBox())!;
  const middle = x + width / 2;
  const line = y + height / 2;
  await page.mouse.move(middle, line);
  await expect(preview).toBeVisible();
  await expect(preview).toHaveCSS("border-top-width", "1px");
  const outline = (await preview.boundingBox())!;
  expect(outline.width).toBe(9);
  expect(outline.height).toBe(9);
  expect(Math.abs(outline.x + 4.5 - middle)).toBeLessThan(1);
  expect(Math.abs(outline.y + 4.5 - line)).toBeLessThan(1);
  await expect(seek).toHaveValue("0");
  await page.mouse.move(middle, y - 5);
  await expect(preview).toBeHidden();

  // Freeze the short animation during the input event so slow test runners can inspect it.
  await previous.evaluate(marker => {
    document.addEventListener("input", () => {
      for (const animation of marker.getAnimations()) {
        animation.pause();
        animation.currentTime = 50;
      }
    }, { once: true });
  });
  await page.mouse.move(middle, line);
  await page.mouse.down();
  await expect(preview).toBeHidden();
  await expect(player.locator("video")).toHaveJSProperty("paused", true);
  expect(Number(await seek.inputValue())).toBeCloseTo(30, 0);
  await expect(previous).toBeVisible();
  const shrinking = (await previous.boundingBox())!;
  expect(shrinking.width).toBeGreaterThan(0);
  expect(shrinking.width).toBeLessThan(9);
  expect(Math.abs(shrinking.x + shrinking.width / 2 - (x + 8 + 4.5))).toBeLessThan(1);
  await previous.evaluate(marker => marker.getAnimations().forEach(animation => animation.finish()));
  await page.mouse.move(middle + (width - 16 - 9) / 4, line, { steps: 5 });
  expect(await previous.evaluate(marker => marker.getAnimations().length)).toBe(0);
  await expect(previous).toBeHidden();
  await expect(preview).toBeHidden();
  await page.mouse.up();
  expect(Number(await seek.inputValue())).toBeCloseTo(45, 0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.mouse.click(middle, line);
  expect(Number(await seek.inputValue())).toBeCloseTo(30, 0);
  expect(await previous.evaluate(marker => marker.getAnimations().length)).toBe(0);
});

test("the playback glyph follows the picture and settings motion follows its menu", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await openPublic(page);
  const player = page.locator(".video-player").first();
  const video = player.locator("video");
  const glyph = player.locator(".video-player__controls .video-player__play-glyph > span").first();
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
      urlPattern: `${media}/*`, latency: 20,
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

for (const mode of ["native", "viewport"]) {
  test(`PLAYER-020: Space toggles playback from the ${mode} fullscreen timeline and activates focused buttons`, async ({ page }) => {
    await openPublic(page);
    const film = (caption: string) => page.locator(".video-player").filter({
      has: page.getByRole("group", { name: `Video controls: ${caption}` }),
    });
    const player = film("First film");
    const video = player.locator("video");
    const other = film("Second film").locator("video");
    await player.getByRole("button", { name: "Pause video" }).click();
    if (mode === "viewport") {
      await player.evaluate(root => Object.defineProperty(root, "requestFullscreen", { value: undefined }));
    }
    const enter = player.getByRole("button", { name: "Enter fullscreen" });
    await enter.click();
    const exit = player.getByRole("button", { name: "Exit fullscreen" });
    await expect(exit).toBeFocused();
    expect(await player.evaluate(root => document.fullscreenElement === root)).toBe(mode === "native");
    await player.getByRole("button", { name: "Unmute audio" }).press("Space");
    await expect(video).toHaveJSProperty("muted", false);
    await expect(video).toHaveJSProperty("paused", true);
    await player.getByRole("slider").focus();
    await page.keyboard.down("Space");
    await expect(video).toHaveJSProperty("paused", false);
    await page.keyboard.down("Space");
    await page.keyboard.up("Space");
    await expect(exit).toBeVisible();
    await expect(video).toHaveJSProperty("paused", false);
    await page.keyboard.press("Space");
    await expect(video).toHaveJSProperty("paused", true);
    await expect(other).toHaveJSProperty("paused", true);
    await player.getByRole("button", { name: "Playback settings" }).press("Space");
    await expect(player.getByRole("menuitemradio", { name: "Auto" })).toBeFocused();
    await page.keyboard.press("Space");
    await expect(player.getByRole("menu")).toBeHidden();
    await expect(video).toHaveJSProperty("paused", true);
    await exit.press("Space");
    await expect(enter).toBeFocused();
    await expect(video).toHaveJSProperty("paused", true);
  });
}

test("ACCESS-006: the phone quality menu opens clear of the sticky header", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await openPublic(page);
  const player = page.locator(".video-player").first();
  const settings = player.getByRole("button", { name: "Playback settings" });
  await expect(settings).toBeEnabled();
  const scroll = await settings.evaluate(button => {
    const row = button.closest(".video-player__controls")!;
    const header = document.querySelector("body > header")!;
    window.scrollBy({ top: row.getBoundingClientRect().top - header.getBoundingClientRect().height - 40, behavior: "instant" });
    return window.scrollY;
  });
  await settings.press("ArrowDown");
  const menu = player.getByRole("menu", { name: "Video quality" });
  const auto = menu.getByRole("menuitemradio", { name: "Auto" });
  await expect(auto).toBeFocused();
  await expect.poll(() => auto.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const header = document.querySelector("body > header")!.getBoundingClientRect();
    const menu = el.parentElement!.getBoundingClientRect();
    const row = el.closest(".video-player__controls")!.getBoundingClientRect();
    return rect.top >= Math.max(header.bottom, menu.top, row.bottom) && rect.bottom <= Math.min(innerHeight, menu.bottom);
  })).toBe(true);
  expect(await page.evaluate(() => window.scrollY)).toBe(scroll);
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
        buttons: [...root.querySelectorAll(".video-player__controls .video-player__button:not([hidden])")].map(el => el.getBoundingClientRect().left - controls.left),
        icons: [...root.querySelectorAll(".video-player__controls :is(.video-player__play-glyph, button svg)")].filter(el => el.getClientRects().length).map(el => el.getBoundingClientRect().width),
        seekTop: seek.top - controls.top, time: box(".video-player__time").width,
      };
    });
    expect(layout).toEqual({
      width: width === 1440 ? 1056 : 358, height: width === 1440 ? 48 : 88, gap: 0,
      buttons: [0, 48, 96, width === 1440 ? 1008 : 310], icons: [24, 24, 24, 24],
      seekTop: width === 1440 ? 0 : 44, time: 96,
    });
  }
});

test("VERIFY-009: control rows and target sizes follow the player container independently of the viewport", async ({page}) => {
  await openPublic(page);
  const player = page.locator(".video-player").first();
  for (const width of [303, 304, 305, 439, 440, 441]) {
    const layout = await player.evaluate((root, width) => {
      root.style.width = `${width}px`;
      const controls = root.querySelector(".video-player__controls")!;
      const strip = controls.getBoundingClientRect();
      const button = controls.querySelector("button")!.getBoundingClientRect();
      const seek = controls.querySelector("input")!.getBoundingClientRect();
      return [strip.width, strip.height, button.width, seek.top - strip.top];
    }, width);
    expect(layout).toEqual([width, width <= 440 ? 88 : 48, width <= 304 ? 44 : 48, width <= 440 ? 44 : 0]);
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
    await expect(page.locator("video").first()).not.toHaveAttribute("autoplay", "");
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
    await first.getByRole("slider").tap();
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeCloseTo(30, 0);
    await expect(first.locator(".video-player__preview")).toBeHidden();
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
  await expect(first.getByRole("alert")).toHaveText("Playback could not start.");
  await expect(first.getByRole("status")).toBeHidden();
  await expect(first.getByRole("button", { name: "Retry" })).toBeVisible();
  await expect(first.getByRole("button", { name: "Play video", exact: true })).toBeVisible();
  await expect(first.locator("video")).toHaveJSProperty("paused", true);
  await expect(page.locator(".video-player").nth(1).getByRole("status")).toBeHidden();
  await expect(page.locator(".video-player").nth(1).getByRole("alert")).toBeHidden();
  await first.locator("video").evaluate((video: HTMLVideoElement) => {
    video.play = () => Promise.reject(new DOMException("Synthetic pause during pending play", "AbortError"));
  });
  await first.getByRole("button", { name: "Play video", exact: true }).click();
  await expect(first.getByRole("status")).toBeHidden();
  await expect(first.getByRole("alert")).toBeHidden();
  await expect(first.getByRole("button", { name: "Retry" })).toBeHidden();
});

async function openEditor(page: Page, firstVideoId = "film-0") {
  await page.goto("/admin");
  await page.getByLabel("Email", { exact: true }).fill("anya@example.test");
  await page.getByLabel("Password", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Homepage", exact: true })).toBeVisible();
  const id = "00000000-0000-4000-8000-000000000321";
  const blocks = [
    { type: "video", videoId: firstVideoId, caption: "First film", playbackUrl: stream,
      track: { kind: "captions", language: "en", vtt: "WEBVTT\n\n00:00.000 --> 00:59.900\n[Wind]" } },
    { type: "video", videoId: "film-1", caption: "Second film", playbackUrl: stream },
  ];
  await page.route(`**/api/admin/publishing/posts/${id}`, route => route.fulfill({json:{id, title:"Private films", slug:"private-films", revision:0, status:"draft", categoryId:"00000000-0000-4000-8000-000000000101", blocks}}));
  await page.route("**/api/admin/publishing/categories", route => route.fulfill({json:{categories:[{id:"00000000-0000-4000-8000-000000000101", name:"Film projects"}]}}));
  await page.route("**/api/admin/publishing/videos/*", route => route.fulfill({json:{id:route.request().url().split("/").at(-1), status:"ready", playbackUrl:stream}}));
  await page.route("**/api/admin/publishing/videos/*/preview", route => route.fulfill({json:{playbackUrl:`${stream}?fresh=${Date.now()}`, posterUrl:`${media}/poster.svg`}}));
  await page.goto(`/admin/posts/${id}`);
  await expect(page.getByRole("button", { name: "Preview", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.frameLocator("#post-preview iframe").locator(".video-player")).toHaveCount(2);
}

test("PLAYER-021: failed private captions return focus to the frame's playback button", async ({ page }) => {
  await openEditor(page);
  const first = page.frameLocator("#post-preview iframe").locator("figure.film").first();
  const track = first.locator("track");
  await track.evaluate((el: HTMLTrackElement) => { el.src = "/unavailable-track.vtt"; });
  await first.getByRole("button", { name: "Show captions" }).press("Enter");
  await expect.poll(() => track.evaluate((el: HTMLTrackElement) => el.readyState)).toBe(3);
  await expect(first.getByRole("button", { name: /captions/ })).toHaveCount(0);
  await expect(first.getByRole("button", { name: "Pause video" })).toBeFocused();
  await expect(first.getByRole("button", { name: "Retry" })).toHaveCount(0);
});

test("private refresh preserves paused time/audio, playing intent and drafts without touching the other preview", async ({ page }) => {
  await openEditor(page);
  const preview = page.frameLocator("#post-preview iframe");
  const first = preview.locator("figure.film").nth(0);
  const second = preview.locator("figure.film").nth(1);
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
  await expect(page.locator("#post-preview iframe")).toHaveCount(0);
  await expect(page.getByLabel("Title", {exact:true})).toHaveValue("Private films");
});

test("private film opens at its authored start and refresh preserves a deliberate seek to zero", async ({ page }) => {
  await openEditor(page, "992d9444-d7ca-46c8-8469-2fe2d863c161");
  const first = page.frameLocator("#post-preview iframe").locator("figure.film").first();
  const video = first.locator("video");
  await expect(first).toHaveClass(/cropped/);
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(6.15);
  await first.getByRole("button", { name: "Pause video", exact: true }).click();
  const seek = first.getByRole("slider", { name: "Seek through video" });
  await seek.press("Home");
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeLessThan(.2);
  await expect(video).toHaveJSProperty("seeking", false);
  const paused = await pausedFrame(video);
  await first.getByRole("button", { name: "Refresh private playback" }).click();
  await expect(first.locator("[data-preview-status]")).toContainText("playback position are kept");
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState)).toBeGreaterThanOrEqual(2);
  await expect(video).toHaveJSProperty("paused", true);
  expect(await video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeLessThan(.2);
  await expect(video).toHaveAttribute("poster", /.+/);
  await expect(first.locator(".video-player__poster")).toBeHidden();
  await expect(first.getByRole("button", { name: "Play from poster" })).toBeHidden();
  await expect.poll(async () => (await pausedFrame(video)).equals(paused)).toBe(true);
});

test("native HLS public projects keep their opening autoplay and manual second film", async ({ playwright, baseURL }) => {
  const browser = await playwright.webkit.launch({ channel: "webkit" });
  try {
    const page = await browser.newPage({ baseURL, viewport: { width: 1440, height: 800 } });
    test.skip(!await page.evaluate(() => document.createElement("video").canPlayType("application/vnd.apple.mpegurl")), "Native HLS is unavailable on this platform.");
    await page.addInitScript(() => {
      for (const name of ["MediaSource", "ManagedMediaSource", "WebKitMediaSource"])
        Object.defineProperty(window, name, { configurable: true, value: undefined });
    });
    await openPublic(page);
    const first = page.locator(".video-player video").first();
    const second = page.locator(".video-player").last();
    await expect.poll(() => first.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.2);
    await expect(first).toHaveAttribute("src", stream);
    await expect(second.locator("video")).toHaveJSProperty("paused", true);
    await second.getByRole("button", { name: "Play video", exact: true }).click();
    await expect(first).toHaveJSProperty("paused", true);
    await expect.poll(() => second.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.2);
  } finally { await browser.close(); }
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
    const first = page.frameLocator("#post-preview iframe").locator("figure.film").first();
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
    await settings.click();
    await choice("144p").click();
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoHeight)).toBe(144);
    await expect(video).toHaveAttribute("poster", /poster.svg/);
    await video.evaluate((v: HTMLVideoElement) => { v.currentTime = 0; });
    await expect(video).toHaveJSProperty("seeking", false);
    const current = await video.getAttribute("src");
    const paused = await pausedFrame(video);
    expect(Math.max(...paused)).toBeGreaterThan(200);
    await first.getByRole("button", { name: "Refresh private playback" }).click();
    await expect(video).not.toHaveAttribute("src", current!);
    await expect(video).toHaveAttribute("src", /144p\.m3u8\?fixtureGrant=144p-\d+/);
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoHeight)).toBe(144);
    await expect(video).toHaveJSProperty("paused", true);
    await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeCloseTo(0, 1);
    await expect.poll(async () => (await pausedFrame(video)).equals(paused)).toBe(true);
  } finally { await browser.close(); }
});

test("a refresh completing after preview disposal cannot resurrect a player or rewrite the draft", async ({ page }) => {
  await openEditor(page);
  let finish: (() => Promise<void>) | undefined;
  await page.route("**/api/admin/publishing/videos/film-0/preview", route => new Promise<void>((resolve) => {
    finish = async () => { await route.fulfill({json:{playbackUrl:`${stream}?late=true`}}); resolve(); };
  }));
  await page.frameLocator("#post-preview iframe").locator("figure.film").first().getByRole("button", { name: "Refresh private playback" }).click();
  await expect.poll(() => Boolean(finish)).toBe(true);
  await page.getByRole("button", { name: "Back to writing", exact: true }).click();
  await finish!();
  await expect(page.locator("#post-preview iframe")).toHaveCount(0);
  await expect(page.getByLabel("Title", {exact:true})).toHaveValue("Private films");
});
