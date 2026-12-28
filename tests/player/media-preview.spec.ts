import { expect, test } from "@playwright/test";

for (const mode of ["native", "viewport"]) {
  test(`CMS-035: Media keeps native button activation inside ${mode} fullscreen`, async ({ page, context }) => {
    await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
    const film = { id: "film-0", kind: "video", label: "Private edit", createdAt: "2026-11-14T01:01:00Z",
      placements: 0, locations: [], pending: false, blocked: null, videoStatus: "ready" };
    await page.route("**/api/admin/publishing/uploads?*", route => route.fulfill({json: { items: [film], more: false }}));
    await page.route("**/api/admin/publishing/uploads/film-0?*", route => route.fulfill({json: film}));
    await page.route("**/api/admin/publishing/videos/film-0/preview", route => route.fulfill({json: {
      playbackUrl: `http://127.0.0.1:${process.env.PLAYER_FIXTURE_PORT ?? 54338}/media/master.m3u8`,
    }}));
    await page.goto("/admin");
    await page.getByLabel("Email", { exact: true }).fill("anya@example.test");
    await page.getByLabel("Password", { exact: true }).fill("test-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("navigation", { name: "Workspace" }).getByRole("link", { name: "Media", exact: true }).click();
    await page.getByRole("button", { name: /^Inspect / }).click();
    const player = page.locator(".video-player");
    const dialog = page.getByRole("dialog");
    const enter = player.getByRole("button", {name: "Enter fullscreen"});
    await expect(enter).toBeVisible();
    await player.getByRole("button", { name: "Pause video" }).click();
    await expect(dialog.locator("video")).toHaveJSProperty("paused", true);
    if (mode === "viewport") await player.evaluate(root => Object.defineProperty(root, "requestFullscreen", { value: undefined }));
    await enter.press("Space");
    await expect(player).toHaveAttribute("data-fullscreen", "true");
    if (mode === "native") await expect.poll(() => player.evaluate(root => root === document.fullscreenElement)).toBe(true);
    else await expect(player).toHaveAttribute("data-fullscreen-fallback", "true");
    const exit = player.getByRole("button", {name: "Exit fullscreen"});
    await expect(exit).toBeFocused();
    await expect(exit).toBeInViewport();
    await page.keyboard.press("Space");
    await expect(enter).toBeFocused();
    await expect(dialog).toBeVisible();
    await expect(dialog.locator("video")).toHaveJSProperty("paused", true);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });
}
