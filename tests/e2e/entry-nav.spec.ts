import { test, expect, type Page } from "@playwright/test";

const backend = "http://127.0.0.1:54329";
const longTitle = "Audience stories from the first rehearsal through the final curtain and everything in between";

test.beforeEach(async ({ context, request }) => {
  await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  await request.post(`${backend}/__reset`, {data:{}});
});

async function checkHeader(page: Page, title: string) {
  const header = page.locator(".entry-header");
  await expect(page.getByRole("heading", {level:1})).toHaveText(title);
  await expect(page.locator("main")).not.toContainText(title);
  const name = header.getByRole("link", {name:"Anya Kasuri", exact:true});
  await expect(name).toHaveAttribute("href", "/");
  const box = (await name.boundingBox())!;
  expect(box.x + box.width / 2).toBeCloseTo(page.viewportSize()!.width / 2, 0);
  const heading = (await header.locator("h1").boundingBox())!;
  expect(heading.x).toBeGreaterThanOrEqual(box.x + box.width);
  expect(heading.x + heading.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

for (const viewport of [{width:1440, height:1000}, {width:390, height:844}, {width:320, height:740}]) {
  test(`entry menu links between projects and restores selection at ${viewport.width}px`, async ({page}, testInfo) => {
    await page.setViewportSize(viewport);
    await page.goto("/work/screen-test");
    await checkHeader(page, "Screen test");
    await page.screenshot({path:testInfo.outputPath("entry-header.png")});
    const toggle = page.locator("#mobile-work summary");
    const menu = page.getByRole("navigation", {name:"Projects", exact:true});
    await expect(toggle).toBeVisible();
    await expect(menu).toBeHidden();
    await toggle.focus();
    await page.keyboard.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(menu.getByRole("heading", {name:"Film projects", exact:true})).toBeVisible();
    const current = menu.getByRole("link", {name:"Screen test", exact:true});
    const next = menu.getByRole("link", {name:longTitle, exact:true});
    await expect(current).toHaveAttribute("aria-current", "page");
    await expect(next).not.toHaveAttribute("aria-current", "page");
    await expect(page.locator("#mobile-work")).not.toHaveAttribute("data-transitioning", "");
    await page.screenshot({path:testInfo.outputPath("project-sheet.png")});
    await expect(page.locator("main")).toHaveJSProperty("inert", true);
    await expect(page.locator('.entry-header > a')).toHaveJSProperty("inert", true);
    await page.keyboard.press("Tab");
    await expect(current).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(toggle).toBeFocused();
    await expect(menu).toBeHidden();
    await expect(page.locator("main")).toHaveJSProperty("inert", false);
    await toggle.click();
    await expect(next).toHaveAttribute("href", "/work/audience-stories");
    await next.click();
    await expect(page).toHaveURL(/\/work\/audience-stories$/);
    await checkHeader(page, longTitle);
    if (viewport.width < 640) expect((await page.locator(".entry-header h1").boundingBox())!.height).toBeGreaterThan(40);
    await page.screenshot({path:testInfo.outputPath("long-title.png")});
    await toggle.click();
    await expect(menu.getByRole("link", {name:longTitle, exact:true})).toHaveAttribute("aria-current", "page");
    await page.keyboard.press("Escape");
    await page.goBack();
    await expect(next).toBeFocused();
    await expect(current).toHaveAttribute("aria-current", "page");
    await page.keyboard.press("Escape");
    await page.getByRole("link", {name:"Anya Kasuri", exact:true}).click();
    await expect(page).toHaveURL("/");
    await expect(page.locator(viewport.width >= 1024 ? "#work-index" : "#mobile-work summary")).toBeVisible();
  });
}

test("entry disclosure reuses the reduced-motion X at every width", async ({page}) => {
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/work/screen-test");
  const toggle = page.locator("#mobile-work summary");
  await toggle.click();
  await expect(page.locator("#mobile-work")).toHaveAttribute("open", "");
  expect(await toggle.evaluate(summary => {
    const bars = [...summary.querySelectorAll<HTMLElement>(".bars > span")];
    return {
      angles: bars.map(bar => { const m = new DOMMatrix(getComputedStyle(bar).transform); return Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI); }),
      dotClip: getComputedStyle(bars[1]!).clipPath,
      animations: summary.parentElement!.getAnimations({subtree:true}).length,
    };
  })).toEqual({angles:[45, 0, -45], dotClip:"inset(0px 11px round 1px)", animations:0});
  await page.setViewportSize({width:390, height:844});
  await expect(page.locator("#mobile-work")).toHaveAttribute("open", "");
  await page.setViewportSize({width:1440, height:1000});
  await expect(page.locator("#mobile-work")).toHaveAttribute("open", "");
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
});

test("a broken project index does not take down a published entry or change a 404", async ({page, request}) => {
  await request.post(`${backend}/__state`, {data:{failWorkIndex:true}});
  try {
    const valid = await page.goto("/work/screen-test");
    expect(valid?.status()).toBe(200);
    await checkHeader(page, "Screen test");
    await page.locator("#mobile-work summary").click();
    await expect(page.getByText("The project index is temporarily unavailable.", {exact:true})).toBeVisible();
    await page.keyboard.press("Escape");
    const missing = await page.goto("/work/unpublished-film");
    expect(missing?.status()).toBe(404);
    await expect(page.getByRole("heading", {level:1})).toHaveText("Project not found");
  } finally {
    await request.post(`${backend}/__reset`, {data:{}});
  }
});

for (const width of [1440, 390]) {
  test(`entry project links and native disclosure work without JavaScript at ${width}px`, async ({browser, baseURL}) => {
    const page = await browser.newPage({baseURL, javaScriptEnabled:false, viewport:{width, height:900}});
    try {
      await page.goto("/work/screen-test");
      const toggle = page.locator("#mobile-work summary");
      await toggle.click();
      const menu = page.getByRole("navigation", {name:"Projects", exact:true});
      await expect(menu.getByRole("link", {name:"Screen test", exact:true})).toHaveAttribute("aria-current", "page");
      await menu.getByRole("link", {name:longTitle, exact:true}).click();
      await expect(page.getByRole("heading", {level:1})).toHaveText(longTitle);
      await toggle.click();
      await menu.getByRole("link", {name:"Screen test", exact:true}).click();
      await expect(page).toHaveURL(/\/work\/screen-test$/);
    } finally { await page.close(); }
  });
}
