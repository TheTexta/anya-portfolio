import { test, expect } from "@playwright/test";
import sharp from "sharp";

test("the homepage defaults to A and only shows alternate artwork by request, even without JavaScript", async ({ browser, baseURL }) => {
  const context = await browser.newContext({baseURL, javaScriptEnabled: false});
  try {
    const page = await context.newPage();
    const artwork = page.locator("#folded-stripes");
    await page.goto("/");
    await expect(artwork).toHaveAttribute("data-fold-variant", "a");
    expect((await context.cookies()).some(cookie => cookie.name === "anya-folds-v1")).toBe(false);
    await context.addCookies([{name: "anya-folds-v1", value: "b", url: page.url()}]);
    await page.reload();
    await expect(artwork).toHaveAttribute("data-fold-variant", "a");

    for (const [variant, asset] of [["a", "folded-stripes"], ["b", "folded-stripes-infrared"], ["c", "marbled-ink"], ["d", "marbled-disc"]]) {
      await page.goto(`/?variant=${variant}`);
      await expect(artwork).toHaveAttribute("data-fold-variant", variant);
      if (variant === "a" || variant === "b") await expect(artwork).toHaveAttribute("data-comparison", "");
      else await expect(artwork).not.toHaveAttribute("data-comparison", "");
      const poster = await artwork.evaluate(canvas => getComputedStyle(canvas.previousElementSibling!).backgroundImage);
      const nameInk = await page.locator("#portfolio-name").evaluate(name => getComputedStyle(name).backgroundImage);
      expect(poster).toContain(`${asset}.`);
      expect(nameInk).toContain(`${asset}-name.`);
    }
    for (const url of ["/?variant=unknown", "/"]) {
      await page.goto(url);
      await expect(artwork).toHaveAttribute("data-fold-variant", "a");
      await expect(artwork).not.toHaveAttribute("data-comparison", "");
    }
  } finally { await context.close(); }
});

test("the transparent edge of the title mask leaves the marbling untouched", async ({ page }) => {
  await page.setViewportSize({width: 2048, height: 1152});
  await page.emulateMedia({reducedMotion: "reduce"});
  await page.goto("/?variant=d");
  test.skip(!await page.evaluate(() => Boolean(document.createElement("canvas").getContext("webgl2"))), "requires WebGL");
  await expect(page.locator("#folded-stripes")).toBeVisible();
  const title = page.locator("#portfolio-name");
  const bounds = (await title.boundingBox())!;
  // Sample across the top of the mask, above the first glyph.
  const clip = {x: Math.ceil(bounds.x) + 4, y: Math.floor(bounds.y) - 3, width: Math.floor(bounds.width) - 8, height: 8};
  const pixels = async () => sharp(await page.screenshot({clip})).raw().toBuffer();
  const withMask = await pixels();
  await title.evaluate(async (element) => {
    // Shrink the mask away from the sampled strip and let the resize observer redraw.
    element.style.fontSize = "12px";
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  const withoutMask = await pixels();
  let maxDifference = 0;
  for (let i = 0; i < withMask.length; i++) {
    maxDifference = Math.max(maxDifference, Math.abs(withMask[i]! - withoutMask[i]!));
  }
  // Allow one 8-bit rounding step between paints, but no visible horizontal line.
  expect(maxDifference).toBeLessThanOrEqual(1);
});

for (const variant of ["c", "d"]) {
  test(`${variant.toUpperCase()} generates a new marbling on reload and keeps it through menu and viewport changes`, async ({ page }) => {
    await page.setViewportSize({width: 390, height: 844});
    await page.emulateMedia({reducedMotion: "reduce"});
    await page.goto(`/?variant=${variant}`);
    test.skip(!await page.evaluate(() => Boolean(document.createElement("canvas").getContext("webgl2"))), "requires WebGL");
    const canvas = page.locator("#folded-stripes");
    const sample = () => page.screenshot({clip: {x: 90, y: 100, width: 180, height: 180}});
    await expect(canvas).toBeVisible();
    const first = await sample();
    const toggle = page.locator("#mobile-work summary");
    await toggle.click();
    await toggle.click();
    await page.setViewportSize({width: 844, height: 390});
    await expect(canvas).toHaveJSProperty("clientWidth", 844);
    await page.setViewportSize({width: 390, height: 844});
    expect((await sample()).equals(first)).toBe(true);

    await page.reload();
    await expect(canvas).toBeVisible();
    expect((await sample()).equals(first)).toBe(false);
  });
}
