import { test, expect } from "@playwright/test";
import sharp from "sharp";

test.use({launchOptions: {args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]}});

for (const viewport of [{width:1440, height:1000}, {width:768, height:450}, {width:640, height:844}, {width:639, height:844}, {width:390, height:844}, {width:320, height:700}]) {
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
      const scale = new DOMMatrixReadOnly(getComputedStyle(document.querySelector(".artwork")!).transform).a;
      return {
        header: rect("header").top, bar: rect("header").height, text: rect(".biography").top, studies: rect("#selected-works").top,
        name: {centre: name.top + name.height / 2, width: name.width},
        sweep: Number(getComputedStyle(document.querySelector("#portfolio-name")!).getPropertyValue("--name-sweep")),
        panel: rect(".print").top,
        panelBottom: rect(".print").bottom,
        bioBottom: rect(".biography").bottom,
        rule: getComputedStyle(header, "::after").content,
        label: rect(".site-name span").top,
        inkCentre: ink.top + ink.height / 2, width: ink.width,
        clip: getComputedStyle(document.querySelector(".print")!).clipPath,
        scale, edge: parseFloat(header.style.getPropertyValue("--edge")) || 0,
        overflow: document.documentElement.scrollWidth > innerWidth,
      };
    }, y);
    const start = await measure(0);
    expect(start.bar).toBe(viewport.width >= 640 ? 48 : 56);
    expect(start.width).toBeGreaterThan(viewport.width);
    expect(start.scale).toBe(1.12);
    expect(start.sweep).toBe(0);
    expect(start.overflow).toBe(false);
    expect(start.edge).toBe(0);
    expect((await measure(Math.floor(viewport.height * 0.55) - 5)).scale).toBeGreaterThan(1);
    expect((await measure(Math.ceil(viewport.height * 0.55))).scale).toBe(1);
    const moved = await measure(120);
    expect(start.rule).toBe("none");
    expect(moved.rule).toBe("none");
    expect(moved.header).toBe(0);
    expect(moved.label).toBe(start.label);
    expect(start.text - moved.text).toBe(120);
    expect(start.studies - moved.studies).toBe(120);
    if (viewport.width >= 640) {
      const midpoint = Math.round(start.bioBottom - start.bar);
      const overlap = await measure(midpoint - viewport.height * 0.13);
      expect(overlap.bioBottom).toBeGreaterThan(start.bar);
      expect(overlap.sweep).toBeCloseTo(0.25, 1);
      const halfway = await measure(midpoint);
      expect(halfway.sweep).toBeCloseTo(0.5, 1);
      expect(halfway.bioBottom).toBeCloseTo(start.bar, 0);
      expect(halfway.edge).toBe(start.bar);
      expect(halfway.name.centre).toBeCloseTo((viewport.height + start.bar) / 2, 1);
      const release = Math.round(start.studies - viewport.height);
      expect((release - midpoint) / viewport.height).toBeCloseTo(0.30, 2);
      const held = await measure(release - Math.round(viewport.height * 0.02));
      expect(held).toMatchObject({sweep:1, panel:0, name:halfway.name});
      expect(halfway.clip).toBe(`inset(${start.bar}px 16px 16px round 8px)`);
      expect(held.clip).toBe(halfway.clip);
      const exit = await measure(release + 250);
      expect(Math.abs(exit.panel + 250)).toBeLessThanOrEqual(1);
      expect(exit.name.centre).toBeCloseTo(held.name.centre + exit.panel, 1);
      expect(exit.sweep).toBe(1);
      expect(await measure(midpoint)).toEqual(halfway);
    } else {
      expect(start.studies).toBe(start.panelBottom);
      expect(start.studies).toBeGreaterThanOrEqual(viewport.height);
      expect(start.name.width).toBe(0);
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
    expect(still.panel).toBe(still.bar + 16);
    expect(still.rule).toBe("none");
    expect(still.width).toBe(viewport.width - 32);
    expect(still.inkCentre - (await measure(120)).inkCentre).toBe(120);
  });
}

test("every legacy URL serves the same framed E print and works without JavaScript", async ({ browser, baseURL }) => {
  const context = await browser.newContext({baseURL, javaScriptEnabled: false});
  try {
    const page = await context.newPage();
    const artwork = page.locator("#folded-stripes");
    for (const url of ["/?variant=a", "/?variant=b", "/?variant=c", "/?variant=d", "/?variant=e", "/?variant=unknown", "/"]) {
      await page.goto(url);
      await expect(page.locator("body")).toHaveAttribute("data-variant", "e");
      await expect(page.getByRole("heading", {name:"Selected work", exact:true})).toBeVisible();
      await expect(artwork).toBeHidden();
      await expect(page.locator(".artwork")).toHaveCSS("transform", "none");
      await expect(page.locator(".print")).toHaveCSS("border-radius", "8px");
      expect(await artwork.evaluate(canvas => getComputedStyle(canvas.previousElementSibling!).backgroundImage)).toContain("marbled-disc.");
      expect(await page.locator("#portfolio-name").evaluate(name => getComputedStyle(name).backgroundImage)).toContain("marbled-disc-name.");
    }
  } finally { await context.close(); }
});

test("the transparent edge of the title mask leaves the marbling untouched", async ({ page }) => {
  await page.setViewportSize({width: 2048, height: 1152});
  await page.emulateMedia({reducedMotion: "reduce"});
  await page.goto("/");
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

test("fresh loads vary the marbling; history, menu and viewport changes preserve it", async ({ page }) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.emulateMedia({reducedMotion: "reduce"});
  await page.goto("/");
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
  await expect(canvas).toHaveJSProperty("clientWidth", 358);
  expect((await sample()).equals(first)).toBe(true);

  const project = await page.locator("#selected-works article h3 a").first().getAttribute("href");
  await page.goto(project!);
  await page.goBack();
  await expect(canvas).toBeVisible();
  expect((await sample()).equals(first)).toBe(true);

  await page.reload();
  await expect(canvas).toBeVisible();
  expect((await sample()).equals(first)).toBe(false);
});
