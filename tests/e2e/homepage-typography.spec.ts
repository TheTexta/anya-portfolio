import { test, expect, type Locator } from "@playwright/test";
import { resumePdf } from "../fixtures/resume";

async function expectMarker(target: Locator, marker: string) {
  await expect.poll(() => target.evaluate((node, selector) => {
    const bar = document.querySelector<HTMLElement>(selector)!;
    if (getComputedStyle(bar).opacity !== "1") return [];
    const { left, right } = node.getBoundingClientRect();
    const { top, height } = bar.getBoundingClientRect();
    const contains = (x: number) => document.elementsFromPoint(x, top + height / 2).includes(bar);
    bar.style.pointerEvents = "auto";
    const hits = [left - 1, left + 1, right - 1, right + 1].map(contains);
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
      await expect(page.locator("body")).toHaveAttribute("data-variant", "e");
      await expect(page.locator("#selected-works")).toHaveCount(1);
      await expect(page.locator("#case-studies")).toHaveCount(0);
      const paragraph = page.locator(".biography");
      const wordmark = page.locator("#portfolio-name");
      const artwork = (await page.locator(".artwork").boundingBox())!;
      await expect(page.locator(".artwork")).toHaveCSS("border-radius", "8px");
      const bioBox = (await paragraph.boundingBox())!;
      await expect(page.getByRole("heading", {level: 1})).toHaveText("Anya Kasuri");
      if (viewport.width >= 1024) {
        expect(artwork).toEqual({x:16, y:64, width:1408, height:868});
        expect(bioBox.width).toBeCloseTo(1170.67, 0);
        expect(await wordmark.boundingBox()).toMatchObject({x:148, width:1144});
        const footer = (await page.locator("footer").boundingBox())!;
        const credit = (await page.locator("footer span").boundingBox())!;
        expect(credit.x + credit.width / 2).toBeCloseTo(viewport.width / 2, 0);
        expect(credit.y + credit.height / 2).toBeCloseTo(footer.y + footer.height / 2, 0);
        await expect(page.locator("footer")).toHaveCSS("height", "44px");
        const attribution = page.getByRole("link", {name:"Designed by dextery.dev", exact:true});
        await expect(attribution).toHaveAttribute("href", "https://dextery.dev/");
        await expect(attribution).toHaveCSS("height", "44px");
        await expect(page.locator("footer")).toHaveCSS("font-size", "14px");
        await expect(page.locator("footer")).toHaveCSS("font-weight", "500");
        expect(bioBox.y + bioBox.height / 2).toBeCloseTo(artwork.y + artwork.height / 2, 0);
        await expect(paragraph).toHaveCSS("font-size", "64px");
        await expect(wordmark).toHaveCSS("mask-image", /portfolio-wordmark/);
        await expect(wordmark).toBeVisible();
      } else {
        expect(artwork).toEqual({x:16, y:72, width:358, height:630});
        expect(bioBox.y - artwork.y).toBe(32);
        expect(bioBox.width).toBeCloseTo(298, 0);
        await expect(wordmark).toBeHidden();
      }
      await expect(paragraph).toHaveCSS("font-family", '"Source Serif 4 Variable", serif');
      await expect(paragraph).toHaveCSS("font-style", "normal");
      await expect(paragraph).toHaveCSS("font-weight", "400");
      await expect(paragraph).toHaveCSS("font-optical-sizing", "auto");
      await expect(paragraph).toHaveCSS("letter-spacing", "normal");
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

test("GRID-003/004, TYPE-005, COLOR-004: editorial widths and ink survive dark mode and fallback type", async ({page}) => {
  await page.emulateMedia({reducedMotion:"reduce",colorScheme:"dark"});
  await page.route("**/*.woff2*", route => route.abort());
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  const contact = page.locator("#contact > p:not(.ink)");
  await expect(contact).toHaveCSS("color","rgb(0, 0, 0)");
  await expect(page.locator("body")).toHaveCSS("background-color","rgb(255, 255, 255)");
  await expect(page.locator("#all-projects")).toHaveCSS("border-top","1px solid rgb(185, 182, 191)");
  for (const width of [320,352,390,639,640,641,768,1024,1920,2560]) {
    await page.setViewportSize({width,height:840});
    const bio = page.locator(".biography");
    const expected = width < 640 ? (width - 32) * 5/6 : width < 1024 ? width - 64 : Math.min(1200, (width - 16) * 5/6 - 16);
    for (const element of [bio, contact]) {
      const box = (await element.boundingBox())!;
      expect(box.width).toBeCloseTo(expected, 1);
      expect(box.x * 2 + box.width).toBeCloseTo(width, 1);
      await expect(element).toHaveCSS("text-align",width < 640 ? "left" : "justify");
      await expect(element).toHaveCSS("hyphens", element === bio && width >= 640 ? "auto" : "manual");
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toEqual(width);
  }
});

test("TYPE-005, LINK-001: justified biography keeps prose readable and dotted links separate", async ({ page, request }) => {
  const backend = "http://127.0.0.1:54329";
  const opening = "A young media strategist constantly fascinated by what motivates audiences to watch, click, and act.";
  const labels = ["TVM President.", "Post-Credits Editor-in-Chief.", "MWS Social media manager."];
  try {
    await request.post(`${backend}/__state`, { data: { biographySegments: [
      { text: opening }, { text: " ", linkId: "mws" },
      { text: labels[0], linkId: "tvm" },
      { text: ` ${labels[1]} `, linkId: "post-credits" },
      { text: labels[2], linkId: "mws" },
    ] } });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    const biography = page.locator(".biography");
    expect(await biography.textContent()).toBe(`${opening} ${labels.join(" ")}`);
    const links = biography.locator("a");
    expect.soft(await links.allTextContents()).toEqual(labels);
    const { maxGap, hasDictionary } = await biography.evaluate(paragraph => {
      const prose = paragraph.firstChild;
      if (!(prose instanceof Text)) throw new Error("Missing opening text");
      const range = new Range();
      const gaps = [...prose.data.matchAll(/ /gu)].map(({ index }) => {
        range.setStart(prose, index);
        range.setEnd(prose, index + 1);
        return range.getBoundingClientRect().width;
      });

      const probe = document.createElement("div");
      probe.lang = "en";
      probe.style.cssText = "position:absolute;visibility:hidden;font:16px/1 monospace;width:7ch;hyphens:auto";
      probe.textContent = "fascinated";
      document.body.append(probe);
      const hasDictionary = probe.offsetHeight > 16;
      probe.remove();
      return { maxGap: Math.max(...gaps), hasDictionary };
    });
    expect(maxGap).toBeGreaterThan(0);
    if (hasDictionary) expect.soft(Math.round(maxGap)).toBeLessThanOrEqual(32);
    for (const link of await links.all()) {
      await expect(link).toHaveCSS("hyphens", "manual");
      await expect(link).toHaveCSS("text-decoration-style", "dotted");
    }
  } finally {
    await request.post(`${backend}/__reset`);
  }
});

test("dotted links fill each gap without shifting wrapped text; plain links sweep across", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  const link = page.locator(".biography a").first();
  const lines = () => link.evaluate(el => Array.from(el.getClientRects(), rect => rect.toJSON()));
  const initial = await lines();
  expect(initial.length).toBeGreaterThan(1);
  await expect(link).toHaveCSS("text-decoration-style", "dotted");
  await expect(link).toHaveCSS("text-decoration-thickness", "2.56px");
  await link.evaluate(el => el.addEventListener("transitionrun", () => {
    for (const animation of el.getAnimations()) animation.pause();
  }, { once: true }));
  await link.hover();
  const gaps = await link.evaluate(el => {
    const animation = el.getAnimations()[0]!;
    const duration = Number(animation.effect!.getTiming().duration);
    const samples = [0, .5, 1].map(t => {
      animation.currentTime = t * duration;
      return parseFloat(getComputedStyle(el).getPropertyValue("--dot-gap"));
    });
    animation.finish();
    return samples;
  });
  expect(gaps[0]!).toBeGreaterThan(gaps[1]!);
  expect(gaps[1]!).toBeGreaterThan(0);
  expect(gaps[2]!).toBeLessThanOrEqual(0);
  await expect(link).toHaveCSS("background-repeat", "repeat-x");
  await expect(link).toHaveCSS("text-decoration-color", "rgba(0, 0, 0, 0)");
  expect(await lines()).toEqual(initial);
  await page.mouse.move(8, 95);
  await expect(link).toHaveCSS("text-decoration-color", "rgb(255, 255, 255)");
  expect(await lines()).toEqual(initial);
  const jump = page.locator(".edition-heading .link-ink");
  await jump.hover();
  await expect(jump).toHaveCSS("background-size", "100% 1.5px");
  await expect(jump).toHaveCSS("background-position-x", "100%");
  await page.mouse.move(8, 95);
  await expect(jump).toHaveCSS("background-size", "0% 1.5px");
  await expect(jump).toHaveCSS("background-position-x", "0%");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.locator("#study-1 a").focus();
  await page.keyboard.press("Tab");
  const next = page.locator("#study-2 a");
  await expect(next).toBeFocused();
  await expect(next).toHaveCSS("background-size", "4px 2px");
  await expect(next).toHaveCSS("text-decoration-color", "rgba(0, 0, 0, 0)");
  expect(await next.evaluate(el => el.getAnimations().length)).toBe(0);
  await expect(page.locator(".nav-underline")).toHaveCSS("opacity", "0");
});

test("the travelling underline follows engagement and collapses only after fading in place", async ({ page }) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: Parameters<typeof getContext>) {
      if (this.id === "folded-stripes" && args[0] === "webgl2") return null;
      return Reflect.apply(getContext, this, args);
    } as typeof getContext;
  });
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  const home = page.getByRole("heading", {level: 1}).getByRole("link");
  await expect(home).toHaveAttribute("href", "#top");
  const name = home.locator("span");
  const projects = page.locator("#work-index summary span");
  const contact = page.getByRole("link", {name: "Contact"}).locator("span");
  const marker = page.locator(".nav-underline");
  const idle = async () => {
    await expect(marker).toHaveCSS("opacity", "0");
    await expect(marker).toHaveCSS("clip-path", "inset(0px 100% 0px 0px)");
    for (const label of await page.locator(".nav-action:visible, .nav-action:visible span").all()) {
      await expect(label).toHaveCSS("text-decoration-line", "none");
    }
  };
  const labels = page.locator("#work-index summary span, .site-name span, .contact span");
  const positions = () => labels.evaluateAll(nodes => nodes.map(node => {
    const {x, y, bottom} = node.getBoundingClientRect();
    return {x, y, baseline:Math.round(bottom)};
  }));
  const initial = await positions();
  const expectAligned = async () => {
    expect(await positions()).toEqual(initial);
    const underline = (await page.locator(".nav-underline").boundingBox())!;
    expect(underline).toMatchObject({y:34, height:1});
    expect(initial.map(({baseline}) => underline.y - baseline)).toEqual([2, 2, 2]);
  };
  await expectAligned();
  expect(await projects.boundingBox()).toMatchObject({x:16});
  await idle();
  await page.mouse.wheel(0, 120);
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(120);
  await idle();
  // Locator.hover scrolls the sticky trigger into view, dismissing temporary menus.
  const point = async (label: Locator) => {
    const box = (await label.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  };
  await point(projects);
  await expect(page.locator("#work-index summary")).toHaveAttribute("aria-expanded", "true");
  await expect(marker).toHaveCSS("transition-duration", "0.06s");
  await expect(page.locator("[data-fold-panel]")).toHaveCSS("clip-path", "inset(0px)");
  const last = page.locator("#work-index a").last();
  await point(last);
  expect(await last.evaluate(el => el.matches(":hover"))).toBe(true);
  expect(await page.evaluate(() => scrollY)).toBe(120);
  await expectMarker(projects, ".nav-underline");
  await expectAligned();
  await point(name);
  await expect(page.locator("#work-index summary")).toHaveAttribute("aria-expanded", "false");
  await expectMarker(name, ".nav-underline");
  await point(contact);
  await expectMarker(contact, ".nav-underline");
  await page.mouse.move(1090, 24);
  await expect(marker).toHaveCSS("opacity", "1");
  await page.mouse.move(720, 24);
  await page.mouse.move(1400, 24);
  await page.mouse.move(720, 24);
  await expectMarker(name, ".nav-underline");
  await expectAligned();
  await page.mouse.move(400, 85);
  await idle();
  await expect(marker).toHaveCSS("transition-duration", "0.15s");
  await projects.click();
  await page.mouse.move(900, 500);
  await expectMarker(projects, ".nav-underline");
  await page.mouse.click(900, 500);
  await idle();
  await page.reload();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", {name:"Skip to content"})).toBeFocused();
  await page.keyboard.press("Tab");
  await expectMarker(projects, ".nav-underline");
  await page.keyboard.press("Tab");
  await expect(home).toBeFocused();
  await expectMarker(name, ".nav-underline");
  await page.keyboard.press("Tab");
  await expect(page.locator(".contact")).toBeFocused();
  await expectMarker(contact, ".nav-underline");
  await expectAligned();
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.keyboard.press("Tab");
  await idle();
  await home.hover();
  await expectMarker(name, ".nav-underline");
  expect(await marker.evaluate(el => el.getAnimations().length)).toBe(0);
  await home.click();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
});

test("CORE-003/005: a legacy URL retains the single editorial layout and fixed Projects label", async ({page}) => {
  await page.goto("/?variant=d");
  const trigger = page.locator("#work-index summary");
  const studies = page.locator("#selected-works article");
  await expect(studies).toHaveCount(3);
  await expect(page.locator("#case-studies")).toHaveCount(0);
  await expect(studies.first().locator(".study-media")).toHaveCSS("border-radius", "8px");
  await expect(studies.last().locator("img")).toHaveAttribute("src", /poster\.png\?audience$/);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", {name:"Skip to content"})).toBeFocused();
  await page.keyboard.press("Tab");
  const before = await page.locator(".site-name").boundingBox();
  for (const index of [0, 1, 2, 1, 0]) {
    await studies.nth(index).evaluate(el => el.scrollIntoView());
    await expect(trigger).toHaveText("Projects");
    await expect(trigger).toHaveAccessibleName("Projects");
    await expect(trigger).toBeFocused();
    await expectMarker(trigger.locator("span"), ".nav-underline");
    expect(await page.locator(".site-name").boundingBox()).toEqual(before);
  }
  await page.keyboard.press("Enter");
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await page.setViewportSize({width:390, height:844});
  await expect(page.locator("#mobile-work summary")).toHaveAccessibleName("Projects");
  await expect(studies.locator("h3")).toHaveText(["Campus broadcast", "Screen test", /^Audience stories/]);
  await expect(page.getByRole("contentinfo")).toBeHidden();
});

for (const width of [1440, 390]) {
  test(`Contact reaches the final section from the homepage and a project at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height:900});
    for (const path of ["/", "/?variant=e", "/work/screen-test"]) {
      await page.goto(path);
      const sheet = width < 1024 && path === "/?variant=e";
      if (sheet) {
        await page.locator("#mobile-work summary").click();
        await expect(page.locator("header .contact")).toHaveJSProperty("inert", true);
      }
      await page.locator(sheet ? "#mobile-work .sheet" : "header").getByRole("link", {name:"Contact", exact:true}).click();
      await expect(page).toHaveURL(path === "/?variant=e" ? "/?variant=e#contact" : "/#contact");
      const contact = page.getByRole("region", {name:"Contact"});
      await expect(contact.getByRole("paragraph")).toBeInViewport({ratio:1});
      if (width >= 1024) await expect(page.getByRole("contentinfo")).toBeInViewport({ratio:.97});
      await expect(contact).toContainText("email or connect with me on LinkedIn.");
      await expect(contact.getByRole("link", {name:"email"})).toHaveAttribute("href", "mailto:anyakasurii@gmail.com");
      await expect(contact.getByRole("link", {name:"LinkedIn"})).toHaveAttribute("href", /linkedin\.com\/in\/anya-kasuri-/);
      await expect(contact.locator('a[href="/resume"]')).toHaveCount(0);
      await expect(page.locator("main")).toHaveJSProperty("inert", false);
      await expect(page.locator("#mobile-work")).not.toHaveAttribute("open", "");
    }
  });
}

test("publishing a résumé adds its inline link to the closing sentence without JavaScript", async ({ browser, baseURL, request }) => {
  const state = "http://127.0.0.1:54329/__state";
  const page = await browser.newPage({baseURL, javaScriptEnabled:false});
  try {
    await request.post(state, {data:{hasResume:true}});
    await page.goto("/#contact");
    const contact = page.getByRole("region", {name:"Contact"});
    await expect(contact).toContainText("email, connect with me on LinkedIn or have a look at my résumé.");
    await expect(contact.getByRole("link", {name:"résumé"})).toHaveAttribute("href", "/resume");
    await expect(contact.getByRole("link", {name:"résumé"})).toHaveAccessibleDescription("Downloads a PDF.");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      contact.getByRole("link", {name:"résumé"}).click(),
    ]);
    expect(download.suggestedFilename()).toBe("Anya-Kasuri-Resume.pdf");
    const response = await request.get("/resume", {maxRedirects:0});
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toBe("application/pdf");
    expect(response.headers()["content-disposition"]).toBe('attachment; filename="Anya-Kasuri-Resume.pdf"');
    expect(await response.body()).toEqual(resumePdf);
  } finally {
    await request.post(state, {data:{hasResume:false}});
    await page.close();
  }
});

test("the default homepage exposes every category and its links without JavaScript", async ({ browser, baseURL }) => {
  const page = await browser.newPage({baseURL, javaScriptEnabled:false});
  try {
    await page.goto("/");
    const archive = page.getByRole("navigation", {name:"All projects"});
    const groups = archive.getByRole("heading", {level:3});
    await expect(archive.getByRole("heading", {level:2})).toHaveText("All projects (3)");
    await expect(groups).toHaveText(["Film projects", "Social media", "TVM Productions"]);
    await expect(page.getByRole("heading", {name:"Selected work"})).toHaveCSS("background-image", "none");
    await expect(page.locator(".nav-underline")).toHaveCSS("opacity", "0");
    await expect(page.locator(".site-name")).toHaveCSS("text-decoration-line", "none");
    for (const width of [1440, 390]) {
      await page.setViewportSize({width, height:900});
      const tops = await groups.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().top));
      expect(new Set(tops).size).toBe(width === 1440 ? 1 : 3);
      for (const link of await archive.getByRole("link").all()) await expect(link).toBeVisible();
    }
    await archive.getByRole("link", {name:"Screen test"}).click();
    await expect(page).toHaveURL(/\/work\/screen-test$/);
  } finally {
    await page.close();
  }
});

test("CORE-003: legacy study URLs provide native editorial links without JavaScript", async ({ browser, baseURL }) => {
  const page = await browser.newPage({baseURL, javaScriptEnabled:false});
  try {
    await page.goto("/?variant=d");
    await expect(page.locator("#selected-works article a")).toHaveCount(3);
    await expect(page.getByRole("link", {name:/Read more/})).toHaveCount(0);
    await page.locator("#selected-works").getByRole("link", {name:"Screen test"}).click();
    await expect(page).toHaveURL(/\/work\/screen-test$/);
    await expect(page.getByRole("heading", {name:"Production notes"})).toBeVisible();
  } finally {
    await page.close();
  }
});
