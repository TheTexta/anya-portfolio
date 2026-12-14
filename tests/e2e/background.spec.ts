import { test, expect } from "@playwright/test";
import sharp from "sharp";

for (const viewport of [{width:1440, height:1000}, {width:390, height:844}]) {
  test(`the ${viewport.width}px biography scrolls immediately and the print reverses`, async ({page}) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({reducedMotion:"no-preference"});
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    const measure = (y: number) => page.evaluate(async scroll => {
      window.scrollTo(0, scroll);
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      const ink = rect(".artwork");
      const name = rect("#portfolio-name");
      const header = document.querySelector("header")!;
      return {
        header: rect("header").top, bar: rect("header").height, text: rect(".biography").top, studies: rect("#selected-works").top,
        name: {centre: name.top + name.height / 2, width: name.width},
        sweep: Number(getComputedStyle(document.querySelector("#portfolio-name")!).getPropertyValue("--name-sweep")),
        panel: rect(".print").top,
        bioBottom: rect(".biography").bottom,
        rule: getComputedStyle(header, "::after").content,
        label: rect(".site-name span").top,
        inkCentre: ink.top + ink.height / 2, width: ink.width,
        clip: getComputedStyle(document.querySelector(".print")!).clipPath,
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    }, y);
    const start = await measure(0);
    expect(start.bar).toBe(viewport.width >= 672 ? 48 : 56);
    expect(start.width).toBeGreaterThan(viewport.width);
    expect(start.sweep).toBe(0);
    expect(start.overflow).toBe(false);
    const moved = await measure(120);
    expect(start.rule).toBe("none");
    expect(moved.rule).toBe("none");
    expect(moved.header).toBe(0);
    expect(moved.label).toBe(start.label);
    expect(start.text - moved.text).toBe(120);
    expect(start.studies - moved.studies).toBe(120);
    if (viewport.width >= 1024) {
      const midpoint = Math.ceil(start.bioBottom);
      const overlap = await measure(midpoint - viewport.height * 0.13);
      expect(overlap.bioBottom).toBeGreaterThan(start.bar);
      expect(overlap.sweep).toBeCloseTo(0.25, 1);
      const halfway = await measure(midpoint);
      expect(halfway.sweep).toBeCloseTo(0.5, 1);
      expect(halfway.name.centre).toBeCloseTo((viewport.height + start.bar) / 2, 1);
      const release = Math.round(start.studies - viewport.height);
      expect((release - midpoint) / viewport.height).toBeCloseTo(0.30, 2);
      const held = await measure(release - 20);
      expect(held).toMatchObject({sweep:1, panel:0, name:halfway.name});
      expect(halfway.clip).toBe(`inset(${start.bar}px 16px 16px round 8px)`);
      expect(held.clip).toBe(halfway.clip);
      const exit = await measure(release + 250);
      expect(Math.abs(exit.panel + 250)).toBeLessThanOrEqual(1);
      expect(exit.name.centre).toBeCloseTo(held.name.centre + exit.panel, 1);
      expect(exit.sweep).toBe(1);
      expect(await measure(midpoint)).toEqual(halfway);
    } else {
      expect(start.studies).toBe(viewport.height);
      expect((await measure(viewport.height)).clip).toBe("inset(0px 16px round 0px 0px 8px 8px)");
      expect(start.inkCentre - moved.inkCentre).toBeGreaterThan(0);
      expect(start.inkCentre - moved.inkCentre).toBeLessThan(120);
    }
    expect(moved.width).toBeLessThan(start.width);
    expect(moved.clip).not.toBe(start.clip);
    expect(await measure(viewport.height)).toMatchObject({header:0, label:start.label, rule:"none"});
    expect(await measure(0)).toEqual(start);
    await page.emulateMedia({reducedMotion:"reduce"});
    await expect(page.locator(".artwork")).toHaveCSS("transform", "none");
    const still = await measure(0);
    expect(still.sweep).toBe(0);
    expect(still.studies).toBeLessThanOrEqual(viewport.height);
    expect(still.rule).toBe("none");
    expect(still.width).toBe(viewport.width - 32);
    expect(still.inkCentre - (await measure(120)).inkCentre).toBe(120);
  });
}

test("the homepage defaults to E with D's artwork and explicit A/C/D backups, even without JavaScript", async ({ browser, baseURL }) => {
  const context = await browser.newContext({baseURL, javaScriptEnabled: false});
  try {
    const page = await context.newPage();
    const artwork = page.locator("#folded-stripes");
    await page.goto("/");
    await expect(artwork).toHaveAttribute("data-fold-variant", "d");
    expect((await context.cookies()).some(cookie => cookie.name === "anya-folds-v1")).toBe(false);
    await context.addCookies([{name: "anya-folds-v1", value: "b", url: page.url()}]);
    await page.reload();
    await expect(artwork).toHaveAttribute("data-fold-variant", "d");

    for (const [variant, asset] of [["a", "folded-stripes"], ["c", "marbled-ink"], ["d", "marbled-disc"]]) {
      await page.goto(`/?variant=${variant}`);
      await expect(artwork).toHaveAttribute("data-fold-variant", variant);
      if (variant === "a") await expect(artwork).toHaveAttribute("data-comparison", "");
      else await expect(artwork).not.toHaveAttribute("data-comparison", "");
      const poster = await artwork.evaluate(canvas => getComputedStyle(canvas.previousElementSibling!).backgroundImage);
      const nameInk = await page.locator("#portfolio-name").evaluate(name => getComputedStyle(name).backgroundImage);
      expect(poster).toContain(`${asset}.`);
      expect(nameInk).toContain(`${asset}-name.`);
      if (variant === "a") {
        const crop = await page.locator("body").getAttribute("style");
        await page.reload();
        expect(await page.locator("body").getAttribute("style")).toBe(crop);
      }
    }
    for (const url of ["/?variant=unknown", "/?variant=b", "/?variant=e", "/"]) {
      await page.goto(url);
      await expect(page.locator("body")).toHaveAttribute("data-variant", "e");
      await expect(page.getByRole("heading", {name:"Selected work", exact:true})).toBeVisible();
      await expect(artwork).toHaveAttribute("data-fold-variant", "d");
      await expect(artwork).not.toHaveAttribute("data-comparison", "");
      expect(await artwork.evaluate(canvas => getComputedStyle(canvas.previousElementSibling!).backgroundImage)).toContain("marbled-disc.");
      expect(await page.locator("#portfolio-name").evaluate(name => getComputedStyle(name).backgroundImage)).toContain("marbled-disc-name.");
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
  // The A's top serif starts at 4.1% of the SVG width. Sample both the
  // transparent edge and the serif to check that the mask really rendered.
  const clip = {x: Math.ceil(bounds.x), y: Math.floor(bounds.y) - 3, width: Math.floor(bounds.width * 0.08), height: 8};
  const pixels = async () => sharp(await page.screenshot({clip})).raw().toBuffer();
  const withMask = await pixels();
  await title.evaluate(async (element) => {
    element.style.display = "none";
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
  const withoutMask = await pixels();
  let clearDifference = 0;
  let inkDifference = 0;
  for (let i = 0; i < withMask.length; i++) {
    const difference = Math.abs(withMask[i]! - withoutMask[i]!);
    const x = Math.floor(i / 3) % clip.width;
    if (x < bounds.width * 0.035) clearDifference = Math.max(clearDifference, difference);
    else inkDifference = Math.max(inkDifference, difference);
  }
  // Allow one 8-bit rounding step between paints, but no visible horizontal line.
  expect(clearDifference).toBeLessThanOrEqual(1);
  expect(inkDifference).toBeGreaterThan(1);
});

for (const variant of ["a", "c", "d"]) {
  test(`${variant.toUpperCase()} ${variant === "a" ? "keeps its fixed fold on reload" : "generates a new marbling on reload"} and stays stable through menu and viewport changes`, async ({ page }) => {
    await page.setViewportSize({width: 390, height: 844});
    await page.emulateMedia({reducedMotion: "reduce"});
    // Exercise the default edition's D print as well as the explicit backups.
    await page.goto(variant === "d" ? "/" : `/?variant=${variant}`);
    test.skip(!await page.evaluate(() => Boolean(document.createElement("canvas").getContext("webgl2"))), "requires WebGL");
    const canvas = page.locator("#folded-stripes");
    const sample = () => page.screenshot({clip: {x: 90, y: 100, width: 180, height: 180}});
    await expect(canvas).toBeVisible();
    const first = await sample();
    const toggle = page.locator("#mobile-work summary");
    await toggle.click();
    await toggle.click();
    await page.setViewportSize({width: 844, height: 390});
    await expect(canvas).toHaveJSProperty("clientWidth", 812);
    await page.setViewportSize({width: 390, height: 844});
    expect((await sample()).equals(first)).toBe(true);

    await page.reload();
    await expect(canvas).toBeVisible();
    expect((await sample()).equals(first)).toBe(variant === "a");
  });
}
