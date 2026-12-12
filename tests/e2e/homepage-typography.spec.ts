import { test, expect, type Locator } from "@playwright/test";

// Hit-test the visible edges, since a clipped marker's layout box spans the row.
async function expectMarker(target: Locator, marker: string) {
  await expect.poll(() => target.evaluate((node, selector) => {
    const bar = document.querySelector<HTMLElement>(selector)!;
    const { left, right } = node.getBoundingClientRect();
    const { top, height } = bar.getBoundingClientRect();
    // Descenders paint above the underline, so hit-test the clipped layer itself.
    const contains = (x: number) => document.elementsFromPoint(x, top + height / 2).includes(bar);
    bar.style.pointerEvents = "auto";
    const hits = [left - 2, left + 2, right - 2, right + 2].map(contains);
    bar.style.removeProperty("pointer-events");
    return hits;
  }, marker)).toEqual([false, true, true, false]);
}

for (const viewport of [{width: 1440, height: 1000}, {width: 390, height: 844}]) {
  test(`homepage type, artwork and inline links match the ${viewport.width}px layout`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({reducedMotion: "reduce"});
    for (const url of ["/", "/?variant=a", "/?variant=c", "/?variant=d"]) {
      await page.goto(url);
      await page.evaluate(() => document.fonts.ready);
      const paragraph = page.locator(".biography");
      const wordmark = page.locator("#portfolio-name");
      const artwork = (await page.locator(".artwork").boundingBox())!;
      const bioBox = (await paragraph.boundingBox())!;
      await expect(page.getByRole("heading", {level: 1})).toHaveText("Anya Kasuri");
      if (viewport.width >= 1024) {
        expect(artwork).toEqual({x:16, y:64, width:1408, height:868});
        expect(bioBox.width).toBeCloseTo(1170.67, 0);
        expect(await wordmark.boundingBox()).toMatchObject({x:148, width:1144});
        expect(await page.locator("footer a").first().boundingBox()).toMatchObject({x:16});
        await expect(page.locator("footer")).toHaveCSS("height", "48px");
        expect(bioBox.y + bioBox.height / 2).toBeCloseTo(artwork.y + artwork.height / 2, 0);
        await expect(paragraph).toHaveCSS("font-size", "64px");
        await expect(wordmark).toHaveCSS("mask-image", /portfolio-wordmark/);
        await expect(wordmark).toBeVisible();
      } else {
        expect(artwork).toEqual({x:16, y:80, width:358, height:630});
        expect(bioBox.y - artwork.y).toBe(32);
        expect(bioBox.width).toBeCloseTo(298, 0);
        await expect(wordmark).toBeHidden();
      }
      await expect(paragraph).toHaveCSS("font-family", '"Source Serif 4 Variable", serif');
      await expect(paragraph).toHaveCSS("font-style", "normal");
      await expect(paragraph).toHaveCSS("font-weight", "400");
      expect(await page.evaluate(() => ({
        loaded: [...document.fonts].some(face => face.family === "Source Serif 4 Variable" && face.status === "loaded"),
        overflow: document.documentElement.scrollWidth > innerWidth,
      }))).toEqual({loaded: true, overflow: false});

      const links = paragraph.locator("a");
      expect(await links.evaluateAll(nodes => nodes.map(node => node.getAttribute("href"))))
        .toEqual(["/work/broadcast", "/work/screen-test", "/work/audience-stories"]);
      for (const element of await links.all()) {
        await expect(element).toHaveCSS("font-family", '"Source Serif 4 Variable", serif');
        await expect(element).toHaveCSS("font-style", "normal");
        await expect(element).toHaveCSS("font-weight", "400");
      }
      await expect(page.getByRole("navigation", {name: "Projects", includeHidden: true}).first()).toHaveCSS("font-family", '"Inter Variable", sans-serif');
    }
  });
}

test("the 2px underline follows the open menu, returns to the name and follows keyboard focus", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  const name = page.getByRole("heading", {level: 1});
  const projects = page.locator("#work-index summary span");
  const contact = page.getByRole("link", {name: "Contact"});
  const labels = page.locator("#work-index summary span, .site-name span, .contact span");
  const positions = () => labels.evaluateAll(nodes => nodes.map(node => {
    const {x, y, bottom} = node.getBoundingClientRect();
    return {x, y, baseline:Math.round(bottom)};
  }));
  const initial = await positions();
  const expectAligned = async () => {
    expect(await positions()).toEqual(initial);
    const underline = (await page.locator(".nav-underline").boundingBox())!;
    expect(underline).toMatchObject({y:35, height:2});
    expect(initial.map(({baseline}) => underline.y - baseline)).toEqual([2, 2, 2]);
  };
  await expectAligned();
  expect(await projects.boundingBox()).toMatchObject({x:16});
  await expectMarker(name, ".nav-underline");
  await projects.hover();
  await page.locator("#work-index a").last().hover();
  await expectMarker(projects, ".nav-underline");
  await expectAligned();
  await name.hover();
  await expect(page.locator("#work-index summary")).toHaveAttribute("aria-expanded", "false");
  await expectMarker(name, ".nav-underline");
  await contact.hover();
  await expectMarker(contact, ".nav-underline");
  await expectAligned();
  await page.mouse.move(400, 85);
  await page.keyboard.press("Tab");
  await expectMarker(projects, ".nav-underline");
  await page.keyboard.press("Tab");
  await expect(contact).toBeFocused();
  await expectMarker(contact, ".nav-underline");
  await expectAligned();
});

test("case study hover keeps the grid still and the moving fill follows the latest choice", async ({ page }) => {
  await page.goto("/");
  const tabs = page.getByRole("navigation", {name:"Case study category"}).getByRole("link");
  const production = tabs.nth(1);
  await production.evaluate(tab => tab.scrollIntoView({ block: "center" }));
  const before = await production.boundingBox();
  await production.hover();
  await expect(production).toHaveCSS("border-top-color", "rgb(4, 0, 15)");
  await expect(production).toHaveCSS("border-radius", "16px");
  expect(await production.boundingBox()).toEqual(before);
  await expectMarker(tabs.first(), ".selection");
  await tabs.last().click();
  await page.keyboard.press("ArrowLeft");
  await expectMarker(production, ".selection");
  await expect(production).toHaveAttribute("aria-current", "location");
  await page.setViewportSize({width: 1100, height: 1000});
  await expectMarker(production, ".selection");
});

test("study copy uses the space above a separate Read more row at each width", async ({page}) => {
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  const long = page.locator("#study-1 .summary");
  const short = page.locator("#study-3 .summary");
  async function measure(box: Locator) {
    return box.evaluate(el => {
      const span = el.querySelector("span")!;
      const link = el.querySelector("a")!.getBoundingClientRect();
      const column = el.getBoundingClientRect();
      const article = el.closest("article")!;
      const media = article.querySelector(".study-media")!.getBoundingClientRect();
      const title = article.querySelector("h2")!.getBoundingClientRect();
      const range = new Range();
      range.selectNodeContents(span);
      const last = [...range.getClientRects()].at(-1)!;
      return {
        chars: span.innerText.length,
        remaining: link.top - last.bottom,
        separate: span.getBoundingClientRect().bottom <= link.top,
        pinned: link.right === column.right && link.bottom === column.bottom,
        mediaHeight: Math.round(media.height),
        titleTop: Math.round(title.top - article.getBoundingClientRect().top),
        linkFromBottom: article.getBoundingClientRect().bottom - link.bottom,
      };
    });
  }
  await expect(long.locator("span")).toHaveText(/…$/);
  const desktop = await measure(long);
  expect(desktop.chars).toBeGreaterThan(700);
  expect(Math.abs(desktop.remaining)).toBeLessThan(20);
  expect(desktop).toMatchObject({separate:true, pinned:true, mediaHeight:606, titleTop:0, linkFromBottom:32});
  await page.setViewportSize({width:390,height:844});
  await expect.poll(async () => (await measure(long)).chars).toBeLessThan(desktop.chars);
  const mobile = await measure(long);
  expect(Math.abs(mobile.remaining)).toBeLessThan(20);
  expect(mobile).toMatchObject({separate:true, pinned:true, mediaHeight:224, titleTop:272, linkFromBottom:32});
  await expect(short.locator("span")).toHaveText("A second published project with a long title.");
  expect((await measure(short)).pinned).toBe(true);
  await page.setViewportSize({width:1440,height:1000});
  await expect.poll(async () => (await measure(long)).chars).toBe(desktop.chars);
});

test("scrolling through stacked studies moves the sticky indicator in both directions without stealing focus", async ({page}) => {
  await page.setViewportSize({width:1440, height:780});
  await page.goto("/");
  const nav = page.getByRole("navigation", {name:"Case study category"});
  const studies = page.getByRole("article");
  await expect(studies).toHaveCount(3);
  await expect(studies.first().locator(".study-media")).toHaveCSS("border-radius", "16px");
  await expect(studies.last().locator("img")).toHaveAttribute("src", /poster\.png\?audience$/);
  await nav.getByRole("link").first().focus();
  for (const i of [0, 1, 2, 1, 0]) {
    await studies.nth(i).evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top - 100));
    const current = nav.getByRole("link").nth(i);
    await expect(current).toHaveAttribute("aria-current", "location");
    await expect(nav.locator("[aria-current]")).toHaveCount(1);
    await expectMarker(current, ".selection");
    expect((await nav.boundingBox())!.y).toBe(48);
    await expect(nav.getByRole("link").first()).toBeFocused();
  }
  await expect(page.locator(".summary [aria-hidden]")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => CSS.highlights.has("study-pending"))).toBe(false);
});

test("case study links scroll below both headers and preserve reading order on phones", async ({ page }) => {
  await page.emulateMedia({reducedMotion: "reduce"});
  await page.goto("/");
  const nav = page.getByRole("navigation", {name:"Case study category"});
  const panels = page.getByRole("article");
  await expect(panels).toHaveCount(3);
  await expect(panels.first()).toHaveAccessibleName("Media Communications");
  await expect(panels.first().locator("img")).toHaveAttribute("src", /\/poster\.png$/);
  await expect(panels.locator("video")).toHaveCount(0);
  await expect(panels.first().locator("p > span")).toHaveText(/^Our crew followed.+…$/);
  await expect(panels.first()).not.toContainText("Closing credits");
  await nav.getByRole("link", {name:"Production"}).click();
  await expect(nav.locator("[aria-current]")).toHaveText("Production");
  expect((await panels.nth(1).boundingBox())!.y).toBe(128);
  await expect(page.locator(".summary [aria-hidden]")).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expect(nav.locator("[aria-current]")).toHaveText("Audience Strategy");
  await expect(nav.locator("[aria-current]")).toBeFocused();
  expect((await panels.last().boundingBox())!.y).toBe(128);
  await expectMarker(nav.locator("[aria-current]"), ".selection");
  await expect(page.getByRole("link", {name:"Contact"})).toHaveAttribute("href", /linkedin\.com\/in\/anya-kasuri-/);
  await expect(page.getByRole("heading", {name:"Seeking Work"})).toBeVisible();
  await page.setViewportSize({width: 390, height: 844});
  await expect(nav).toBeHidden();
  await expect(page.getByRole("link", {name:/Read more about Audience stories/})).toBeFocused();
  await expect(page.getByRole("article")).toHaveCount(3);
  await expect(page.locator("#case-studies h2")).toHaveText(["Campus broadcast", "Screen test", /^Audience stories/]);
  await expect(page.getByRole("contentinfo")).toBeHidden();
  await page.setViewportSize({width: 1440, height: 1000});
  await expect(nav.locator("[aria-current]")).toHaveText("Audience Strategy");
});

test("case studies remain readable and link to complete projects without JavaScript", async ({ browser, baseURL }) => {
  const page = await browser.newPage({baseURL, javaScriptEnabled:false});
  try {
    await page.goto("/");
    await expect(page.getByRole("navigation", {name:"Case study category"})).toBeHidden();
    await expect(page.getByRole("link", {name:/Read more/})).toHaveCount(3);
    await page.getByRole("link", {name:"Read more about Screen test"}).click();
    await expect(page).toHaveURL(/\/work\/screen-test$/);
    await expect(page.getByRole("heading", {name:"Production notes"})).toBeVisible();
  } finally {
    await page.close();
  }
});
