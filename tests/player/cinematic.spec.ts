import { expect, test } from "@playwright/test";

test("PLAYER-011/020: timeline timestamp and scoped shortcuts leave the rest of the page alone", async ({page}) => {
  await page.goto("/work/player-fixture");
  const player = page.locator(".video-player").first();
  const video = player.locator("video");
  await expect.poll(() => video.evaluate((v:HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.1);
  const slider = player.getByRole("slider");
  await slider.press("k");
  await expect(video).toHaveJSProperty("paused", true);
  await slider.press("Home");
  await slider.hover();
  await expect(player.locator(".video-player__seek-time")).toHaveText("0:30");
  await expect(slider).toHaveValue("0");
  await slider.press("ArrowRight");
  await expect(slider).toHaveValue("5");
  await slider.press("m");
  await expect(video).toHaveJSProperty("muted", false);
  await slider.press("f");
  await expect(player).toHaveAttribute("data-fullscreen","true");
  await page.keyboard.press("Escape");
  await expect(player).not.toHaveAttribute("data-fullscreen","true");
  await expect(slider).toBeFocused();
  await page.locator("article > a").focus();
  await page.keyboard.press("m");
  await page.keyboard.press("k");
  await expect(video).toHaveJSProperty("muted", false);
  await expect(video).toHaveJSProperty("paused", true);
});

test("PLAYER-014/015: idle fullscreen hides controls, pointer and keyboard restore them", async ({page}) => {
  await page.goto("/work/player-fixture");
  const player = page.locator(".video-player").first();
  const row = player.locator(".video-player__controls");
  await expect.poll(() => player.locator("video").evaluate((v:HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.1);
  await player.getByRole("button",{name:"Enter fullscreen"}).click();
  await page.mouse.move(320,180);
  await expect(row).toHaveCSS("opacity","0",{timeout:5500});
  await page.mouse.move(330,180);
  await expect(row).toHaveCSS("opacity","1");
  await page.keyboard.press("Shift+Tab");
  await expect(player.getByRole("slider")).toBeFocused();
  const time = () => player.locator("video").evaluate((v:HTMLVideoElement) => v.currentTime);
  await expect.poll(time).toBeGreaterThan(await time() + 2.6);
  await expect(row).toHaveCSS("opacity","1");
});

test("PLAYER-017/018: retain the poster until a delayed stream presents a frame", async ({page}) => {
  let start = () => {};
  const blocked = new Promise<void>(resolve => { start = resolve; });
  await page.route("**/master.m3u8", async route => { await blocked; await route.continue(); });
  const player = page.locator(".video-player").first();
  const poster = player.locator(".video-player__poster");
  const loading = player.locator(".video-player__loading");
  try {
    await page.goto("/work/player-fixture",{waitUntil:"domcontentloaded"});
    await expect(loading).toBeVisible();
    await expect(poster).toBeVisible();
  } finally { start(); }
  await expect.poll(() => player.locator("video").evaluate((v:HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.1);
  await expect(poster).toBeHidden();
  await expect(loading).toBeHidden();
});

test("PLAYER-021: published cues load in the native text track and controls fit a 320px screen", async ({page}) => {
  await page.setViewportSize({width:320,height:760});
  await page.goto("/work/captioned-film");
  const player = page.locator(".video-player").first();
  await player.getByRole("button", {name:"Show captions"}).click();
  const track = player.locator("track");
  await expect.poll(() => track.evaluate((el:HTMLTrackElement) => el.readyState)).toEqual(2);
  expect(await track.evaluate((el:HTMLTrackElement) => el.track.mode)).toBe("showing");
  await expect.poll(() => track.evaluate((el:HTMLTrackElement) => el.track.activeCues?.length)).toEqual(1);
  await player.getByRole("button",{name:"Hide captions"}).click();
  expect(await track.evaluate((el:HTMLTrackElement) => el.track.mode)).toBe("disabled");
  await expect(page.locator(".video-player").last().getByRole("button",{name:/captions/})).toHaveCount(0);
  await expect(player.locator(".video-player__controls")).toHaveCSS("height","88px");
  expect(await player.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
});

test("PLAYER-021: a failed text track removes CC without interrupting playback", async ({page}) => {
  await page.goto("/work/captioned-film");
  const player = page.locator(".video-player").first();
  const track = player.locator("track");
  await track.evaluate((el:HTMLTrackElement) => { el.src = "/unavailable-track.vtt"; });
  await player.getByRole("button",{name:"Show captions"}).press("Enter");
  await expect.poll(() => track.evaluate((el:HTMLTrackElement) => el.readyState)).toBe(3);
  await expect(player.getByRole("button",{name:/captions/})).toHaveCount(0);
  await expect(player.getByRole("button",{name:"Pause video"})).toBeFocused();
  await expect(player.getByRole("button",{name:"Retry"})).toHaveCount(0);
  await expect.poll(() => player.locator("video").evaluate((v:HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.2);
});

test("PLAYER-015/021: fullscreen leaves bottom cues visible and restores focus when poster play disappears", async ({page}) => {
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.setViewportSize({width:960,height:540});
  await page.goto("/work/captioned-film");
  const player = page.locator(".video-player").filter({has:page.getByRole("group",{name:"Video controls: First film"})});
  await player.evaluate(el => Object.defineProperty(el, "requestFullscreen", {value:undefined}));
  const poster = player.getByRole("button",{name:"Play from poster"});
  await poster.press("f");
  await expect(player).toHaveAttribute("data-fullscreen-fallback","true");
  await poster.press("Enter");
  await expect(poster).toBeHidden();
  await player.getByRole("button",{name:"Show captions"}).click();
  await expect.poll(() => player.locator("track").evaluate((el:HTMLTrackElement) => el.track.activeCues?.length)).toBe(1);
  const video = (await player.locator("video").boundingBox())!;
  const row = (await player.locator(".video-player__controls").boundingBox())!;
  expect(video.y + video.height).toBeLessThanOrEqual(row.y);
  await page.keyboard.press("Escape");
  await expect(player.getByRole("button",{name:"Pause video"})).toBeFocused();
});

test("ACCESS-021/022: viewport fullscreen retains enlarged time, reflow and forced colours", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  await page.goto("/work/captioned-film");
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  const player = page.locator(".video-player").filter({
    has: page.getByRole("group", { name: "Video controls: First film" }),
  });
  await player.evaluate(root => Object.defineProperty(root, "requestFullscreen", { value: undefined }));
  await player.getByRole("button", { name: "Enter fullscreen" }).press("Enter");
  await expect(player).toHaveAttribute("data-fullscreen-fallback", "true");

  const controls = player.getByRole("group", { name: "Video controls: First film" });
  const time = controls.locator(".video-player__time");
  await expect(time).toHaveCSS("font-size", "28px");
  const seek = (await controls.getByRole("slider").boundingBox())!;
  const timestamp = (await time.boundingBox())!;
  expect(timestamp.y).toBeGreaterThanOrEqual(seek.y + seek.height);
  expect(timestamp.x + timestamp.width).toBeLessThanOrEqual(320);
  await expect(controls).toHaveCSS("border-top-width", "1px");
  await expect(controls.locator(".video-player__play-glyph > span").first()).toHaveCSS("forced-color-adjust", "none");
});
