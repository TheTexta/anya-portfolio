import { expect, test } from "@playwright/test";

test("MOTION-005: live reduced motion stops autoplay and preserves a deliberately played film", async ({page}) => {
  await page.goto("/work/player-fixture");
  const player = page.locator(".video-player").first();
  const film = player.locator("video");
  const time = () => film.evaluate(video => {
    if (!(video instanceof HTMLVideoElement)) throw new Error("Expected the opening film");
    return video.currentTime;
  });
  await expect.poll(time).toBeGreaterThan(0.2);
  await page.emulateMedia({reducedMotion: "reduce"});
  await expect(film).toHaveJSProperty("paused", true);
  const paused = await time();

  await player.getByRole("button", {name: "Play video", exact: true}).click();
  await expect.poll(time).toBeGreaterThan(paused + 0.1);
  await page.emulateMedia({reducedMotion: "no-preference"});
  const before = await time();
  await page.emulateMedia({reducedMotion: "reduce"});
  await expect.poll(time).toBeGreaterThan(before + 0.1);
});
