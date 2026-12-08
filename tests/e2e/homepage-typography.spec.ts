import { test, expect } from "@playwright/test";

for (const viewport of [{width: 1440, height: 1000}, {width: 390, height: 844}]) {
  test(`homepage prose is upright 400 while the artwork name stays italic at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({reducedMotion: "reduce"});
    for (const url of ["/", "/?variant=a", "/?variant=c", "/?variant=d"]) {
      await page.goto(url);
      await page.evaluate(() => document.fonts.ready);
      const paragraph = page.locator("main > p");
      const heading = page.locator("#portfolio-name");
      await expect(paragraph).toHaveCSS("font-family", '"Instrument Serif", serif');
      await expect(paragraph).toHaveCSS("font-style", "normal");
      await expect(paragraph).toHaveCSS("font-weight", "400");
      await expect(heading).toHaveCSS("font-family", '"Instrument Serif", serif');
      await expect(heading).toHaveCSS("font-style", "italic");
      await expect(heading).toHaveCSS("font-weight", "400");
      expect(await page.evaluate(() => ({
        normal: document.fonts.check('normal 400 20px "Instrument Serif"'),
        italic: document.fonts.check('italic 400 20px "Instrument Serif"'),
        loadedStyles: [...document.fonts].filter(face => face.family === "Instrument Serif" && face.weight === "400" && face.status === "loaded").map(face => face.style).sort(),
        overflow: document.documentElement.scrollWidth > innerWidth,
      }))).toEqual({normal: true, italic: true, loadedStyles: ["italic", "normal"], overflow: false});

      const preview = paragraph.locator("[data-preview]").first();
      await preview.locator("a").focus();
      await expect(preview.locator('[role="tooltip"]')).toBeVisible();
      // Include the anchor, preview title, and descriptive text, not only the paragraph.
      for (const element of await preview.locator("a, [role=tooltip] span").all()) {
        await expect(element).toHaveCSS("font-family", '"Instrument Serif", serif');
        await expect(element).toHaveCSS("font-style", "normal");
        await expect(element).toHaveCSS("font-weight", "400");
      }
      await expect(page.getByRole("navigation", {name: "Projects", includeHidden: true}).first()).toHaveCSS("font-family", '"Inter Variable", sans-serif');
    }
  });
}

test("the live glyph mask uses the artwork name's italic face and DOM metrics", async ({ page }) => {
  await page.emulateMedia({reducedMotion: "reduce"});
  await page.addInitScript(() => {
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function(text, x, y, maxWidth) {
      if (text === "Anya Kasuri") {
        const heading = document.querySelector("#portfolio-name")!;
        const rect = heading.getBoundingClientRect();
        const baseline = heading.querySelector("span")!.getBoundingClientRect();
        const style = getComputedStyle(heading);
        const expected = document.createElement("canvas").getContext("2d")!;
        expected.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        heading.setAttribute("data-mask-metrics-match", String(
          this.font === expected.font &&
          this.textAlign === "right" && x === baseline.left - rect.left && y === baseline.top - rect.top
        ));
        heading.setAttribute("data-mask-font-size", style.fontSize);
      }
      if (maxWidth === undefined) fillText.call(this, text, x, y);
      else fillText.call(this, text, x, y, maxWidth);
    };
  });
  await page.goto("/");
  test.skip(!await page.evaluate(() => Boolean(document.createElement("canvas").getContext("webgl2"))), "requires WebGL");
  await expect(page.locator("#folded-stripes")).toBeVisible();
  await expect(page.locator("#portfolio-name")).toHaveAttribute("data-mask-metrics-match", "true");
  await page.setViewportSize({width: 390, height: 844});
  await expect.poll(() => page.locator("#portfolio-name").evaluate(heading =>
    heading.getAttribute("data-mask-font-size") === getComputedStyle(heading).fontSize,
  )).toBe(true);
  await expect(page.locator("#portfolio-name")).toHaveAttribute("data-mask-metrics-match", "true");
});
