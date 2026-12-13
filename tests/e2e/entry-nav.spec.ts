import { test, expect, type Page } from "@playwright/test";

const backend = "http://127.0.0.1:54329";
const longTitle = "Audience stories from the first rehearsal through the final curtain and everything in between";

test.beforeEach(async ({ context, request }) => {
  await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  await request.post(`${backend}/__reset`, {data:{}});
});

async function checkHeader(page: Page, title: string) {
  const header = page.getByRole("banner");
  const {width} = page.viewportSize()!;
  const desktop = width >= 1024;
  await expect(page.getByRole("main").getByRole("heading", {level:1})).toHaveText(title);
  await expect(header.getByRole("heading", {level:1})).toHaveCount(0);
  await expect(header).toHaveCSS("height", desktop ? "36px" : "64px");
  await expect(header.locator(".nav-underline")).toHaveCSS("height", "2px");
  await expect(header.locator(".nav-underline")).toHaveCSS("top", desktop ? "29px" : "44px");
  await expect(header.getByRole("link", {name:"Contact"})).toHaveCount(desktop ? 1 : 0);
  const name = header.getByRole("link", {name:"Anya Kasuri", exact:true});
  await expect(name).toHaveAttribute("href", "/");
  await expect(name).toHaveCSS("font-weight", "700");
  const box = (await name.boundingBox())!;
  if (desktop) expect(box.x + box.width / 2).toBeCloseTo(width / 2, 0);
  else expect(box.x + box.width).toBeCloseTo(width - 16, 0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

for (const viewport of [{width:1440, height:1000}, {width:390, height:844}, {width:320, height:740}]) {
  test(`entry menu links between projects and restores selection at ${viewport.width}px`, async ({page}, testInfo) => {
    await page.setViewportSize(viewport);
    await page.goto("/work/screen-test");
    await checkHeader(page, "Screen test");
    await page.screenshot({path:testInfo.outputPath("entry-header.png")});
    const desktop = viewport.width >= 1024;
    const toggle = page.locator(desktop ? "#work-index summary" : "#mobile-work summary");
    const menu = page.locator(desktop ? "#project-list" : "#mobile-projects");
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
    if (desktop) {
      expect(await menu.boundingBox()).toMatchObject({x:0, y:36, width:viewport.width});
      expect(await menu.getByRole("heading").last().boundingBox()).toMatchObject({x:968, y:70});
    } else {
      expect(await toggle.boundingBox()).toMatchObject({x:0, y:0, width:64, height:64});
      expect(await menu.getByRole("heading").first().boundingBox()).toMatchObject({x:16, y:80});
      expect(await current.boundingBox()).toMatchObject({x:16, width:viewport.width - 32});
      await expect(current).toHaveCSS("font-family", /Source Serif 4/);
    }
    await page.screenshot({path:testInfo.outputPath("project-sheet.png")});
    await expect(page.locator("main")).toHaveJSProperty("inert", !desktop);
    await expect(page.locator('header a[href="/"]')).toHaveJSProperty("inert", !desktop);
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

test("project pages switch between the shared mobile sheet and desktop dropdown without leaving content inert", async ({page}) => {
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.setViewportSize({width:390, height:844});
  await page.goto("/work/screen-test");
  const toggle = page.locator("#mobile-work summary");
  await toggle.click();
  await expect(page.locator("#mobile-work .sheet .menu-close")).toBeVisible();
  await expect(page.locator("main")).toHaveJSProperty("inert", true);
  await page.setViewportSize({width:1440, height:1000});
  await expect(page.locator("#mobile-work")).not.toHaveAttribute("open", "");
  await expect(page.locator("main")).toHaveJSProperty("inert", false);
  await page.locator("#work-index summary").hover();
  await expect(page.locator('#project-list [aria-current="page"]')).toHaveText("Screen test");
  await page.setViewportSize({width:390, height:844});
  await expect(page.locator("#work-index summary")).toHaveAttribute("aria-expanded", "false");
  await expect(toggle.locator(".menu-bars")).toBeVisible();
});

test("a broken project index does not take down a published entry or change a 404", async ({page, request}) => {
  await request.post(`${backend}/__state`, {data:{failWorkIndex:true}});
  try {
    const valid = await page.goto("/work/screen-test");
    expect(valid?.status()).toBe(200);
    await checkHeader(page, "Screen test");
    await page.locator("#work-index summary").click();
    await expect(page.locator("#project-list")).toHaveText("The project index is temporarily unavailable.");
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
      const toggle = page.locator(width >= 1024 ? "#work-index summary" : "#mobile-work summary");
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
