import { test, expect, type Locator } from "@playwright/test";

// Hit-test the visible edges, since a clipped marker's layout box spans the row.
async function expectMarker(target: Locator, marker: string) {
  await expect.poll(() => target.evaluate((node, selector) => {
    const bar = document.querySelector<HTMLElement>(selector)!;
    if (getComputedStyle(bar).opacity !== "1") return [];
    const { left, right } = node.getBoundingClientRect();
    const { top, height } = bar.getBoundingClientRect();
    // Descenders paint above the underline, so hit-test the clipped layer itself.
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
        await expect(page.locator("footer")).toHaveCSS("height", "16px");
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
  await expect(jump).toHaveCSS("background-position-x", "0%");
  await expect(jump).toHaveCSS("background-size", "100% 1.5px");
  await page.mouse.move(8, 95);
  await expect(jump).toHaveCSS("background-position-x", "100%");
  await expect(jump).toHaveCSS("background-size", "0% 1.5px");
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
  // Exercise the header's motion without the independent WebGL artwork's
  // software rendering competing for frames on CI.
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
  await idle();
  await projects.hover();
  await page.locator("#work-index a").last().hover();
  await expectMarker(projects, ".nav-underline");
  await expectAligned();
  await name.hover();
  await expect(page.locator("#work-index summary")).toHaveAttribute("aria-expanded", "false");
  await expectMarker(name, ".nav-underline");
  await contact.hover();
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
  await projects.click();
  await page.mouse.move(900, 500);
  await expectMarker(projects, ".nav-underline");
  await page.mouse.click(900, 500);
  await idle();
  await page.reload();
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

test("the category turns up inside the Projects trigger and still opens the dropdown", async ({ page }) => {
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.goto("/?variant=d");
  await page.evaluate(() => document.fonts.ready);
  const trigger = page.locator("#work-index summary");
  const name = page.locator(".site-name");
  const before = await name.boundingBox();
  await expect(trigger).toHaveAccessibleName("Projects");
  await expect(page.locator("#case-studies nav")).toHaveCount(0);
  const turn = await trigger.evaluate(async el => {
    document.querySelector("#study-1")!.scrollIntoView();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return el.getAnimations({subtree:true}).map(a => {
      a.pause();
      a.currentTime = 45;
      return (a.effect as KeyframeEffect).target!.getBoundingClientRect().top;
    });
  });
  expect(turn).toHaveLength(2);
  expect(Math.min(...turn)).toBeLessThan(0);
  expect(Math.max(...turn)).toBeGreaterThan(20);
  // Interrupt the first turn before it finishes.
  await page.locator("#study-2").evaluate(el => el.scrollIntoView());
  await expect(trigger).toHaveAccessibleName("Production, Projects");
  await expect(trigger).toHaveText("Production");
  expect(await name.boundingBox()).toEqual(before);
  // Move onto the sticky header without Playwright scrolling the target to centre.
  const box = (await trigger.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.locator("#project-list")).toBeVisible();
  await expect(trigger).toHaveText("Production");
  await expectMarker(trigger.locator("span"), ".nav-underline");
  await page.keyboard.press("Escape");
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
});

test("study copy uses the space above a separate Read more row at each width", async ({page}) => {
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/?variant=d");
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
        ratio: media.width / media.height,
        mediaBottom: article.getBoundingClientRect().bottom - media.bottom,
        titleTop: Math.round(title.top - article.getBoundingClientRect().top),
        linkFromBottom: article.getBoundingClientRect().bottom - link.bottom,
      };
    });
  }
  await expect(long.locator("span")).toHaveText(/…$/);
  const desktop = await measure(long);
  expect(desktop.chars).toBeGreaterThan(700);
  expect(Math.abs(desktop.remaining)).toBeLessThan(20);
  expect(desktop).toMatchObject({separate:true, pinned:true, mediaBottom:0, titleTop:0, linkFromBottom:0});
  expect(desktop.ratio).toBeCloseTo(16/9, 3);
  await short.scrollIntoViewIfNeeded();
  await expect.poll(async () => (await measure(short)).ratio).toBeCloseTo(4/3, 3);
  expect((await measure(short)).mediaBottom).toBe(0);
  await page.setViewportSize({width:390,height:844});
  await long.scrollIntoViewIfNeeded();
  await expect(long.locator("span")).toHaveCSS("-webkit-line-clamp", "12");
  const mobile = await measure(long);
  expect(mobile.ratio).toBeCloseTo(16/9, 3);
  expect(mobile).toMatchObject({separate:true, pinned:true, titleTop:233, linkFromBottom:0});
  expect((await measure(short)).ratio).toBeCloseTo(4/3, 3);
  await expect(short.locator("span")).toHaveText("A second published project with a long title.");
  expect((await measure(short)).pinned).toBe(true);
  await page.setViewportSize({width:1440,height:1000});
  await expect.poll(async () => (await measure(long)).chars).toBe(desktop.chars);
});

test("desktop alternates by visible study, while phones always put the still first", async ({page, request}) => {
  const state = "http://127.0.0.1:54329/__state";
  await page.emulateMedia({reducedMotion:"reduce"});
  await request.post(state, {data:{withdrawn:["screen-test"]}});
  try {
    await page.goto("/?variant=d");
    await page.evaluate(() => document.fonts.ready);
    const rows = page.locator("#case-studies article");
    const rowGap = () => rows.evaluateAll(([first, second]) =>
      second!.getBoundingClientRect().top - first!.getBoundingClientRect().bottom);
    const positions = () => rows.evaluateAll(articles => articles.map(article => {
      const title = article.querySelector("h2")!;
      const text = title.getBoundingClientRect();
      const copy = title.parentElement!.getBoundingClientRect();
      const frame = article.querySelector(".study-media")!.getBoundingClientRect();
      return {
        gap: Math.max(frame.left - copy.right, copy.left - frame.right, text.top - frame.bottom),
        gutters: [Math.round(Math.min(text.left, frame.left)), Math.round(innerWidth - Math.max(text.right, frame.right))],
        mediaLeft: frame.left < text.left,
        title: getComputedStyle(title).textAlign,
      };
    }));
    for (const width of [1920, 1440, 1024]) {
      await page.setViewportSize({width, height:900});
      expect(await rowGap()).toBe(32);
      expect(await positions()).toEqual([
        {gap:16, gutters:[16,16], mediaLeft:false, title:"start"},
        {gap:16, gutters:[16,16], mediaLeft:true, title:"right"},
      ]);
    }
    await page.setViewportSize({width:390, height:844});
    expect(await rowGap()).toBe(48);
    expect(await positions()).toEqual(Array(2).fill({gap:32, gutters:[16,16], mediaLeft:false, title:"justify"}));
  } finally {
    await request.post(state, {data:{withdrawn:[]}});
  }
});

test("the desktop header follows studies in both directions without stealing focus", async ({page}) => {
  await page.setViewportSize({width:1440, height:780});
  await page.goto("/?variant=d");
  const trigger = page.locator("#work-index summary");
  const studies = page.getByRole("article");
  await expect(studies).toHaveCount(3);
  await expect(studies.first().locator(".study-media")).toHaveCSS("border-radius", "8px");
  await expect(studies.last().locator("img")).toHaveAttribute("src", /poster\.png\?audience$/);
  await page.keyboard.press("Tab");
  await expect(trigger).toBeFocused();
  // The centre of the reading area crosses the empty space between two studies.
  for (const [offset, label] of [[8, "Media Communications"], [24, "Production"]] as const) {
    await studies.first().evaluate((el, offset) => {
      const centre = (innerHeight + document.querySelector("header")!.offsetHeight) / 2;
      scrollBy(0, el.getBoundingClientRect().bottom + offset - centre);
    }, offset);
    await expect(trigger).toHaveText(label);
  }
  for (const i of [0, 1, 2, 1, 0]) {
    await studies.nth(i).evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top - 100));
    await expect(trigger).toHaveText(["Media Communications", "Production", "Audience Strategy"][i]!);
    await expect(trigger).toBeFocused();
    await expectMarker(trigger.locator("span"), ".nav-underline");
  }
  await page.keyboard.press("Enter");
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(trigger).toHaveText("Projects");
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(trigger).toHaveAccessibleName("Projects");
  await expect(page.locator(".summary [aria-hidden]")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => CSS.highlights.has("study-pending"))).toBe(false);
});

test("reduced motion switches categories immediately and preserves phone reading order", async ({ page }) => {
  await page.emulateMedia({reducedMotion: "reduce"});
  await page.goto("/?variant=d");
  const trigger = page.locator("#work-index summary");
  const panels = page.getByRole("article");
  await expect(panels).toHaveCount(3);
  await expect(panels.first()).toHaveAccessibleName("Media Communications");
  await expect(panels.first().locator("img")).toHaveAttribute("src", /\/poster\.png$/);
  await expect(panels.locator("video")).toHaveCount(0);
  await expect(panels.first().locator("p > span")).toHaveText(/^Our crew followed.+…$/);
  await expect(panels.first()).not.toContainText("Closing credits");
  await panels.nth(1).evaluate(el => el.scrollIntoView());
  await expect(trigger).toHaveAccessibleName("Production, Projects");
  expect(await trigger.evaluate(el => el.getAnimations({subtree:true}).length)).toBe(0);
  await expect(page.locator(".summary [aria-hidden]")).toHaveCount(0);
  await panels.last().evaluate(el => el.scrollIntoView());
  await expect(trigger).toHaveText("Audience Strategy");
  await page.setViewportSize({width: 390, height: 844});
  await expect(trigger).toBeHidden();
  await expect(trigger).toHaveText("Projects");
  await expect(page.locator("#mobile-work summary")).toHaveAccessibleName("Projects");
  await expect(page.getByRole("article")).toHaveCount(3);
  await expect(page.locator("#case-studies h2")).toHaveText(["Campus broadcast", "Screen test", /^Audience stories/]);
  await expect(page.getByRole("contentinfo")).toBeHidden();
  await page.setViewportSize({width: 1440, height: 1000});
  await expect(trigger).toHaveText("Audience Strategy");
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
    const response = await request.get("/resume", {maxRedirects:0});
    expect(response.status()).toBe(302);
    expect(response.headers().location).toBe("/api/publishing/resume");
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

test("stacked case studies remain readable and link to complete projects without JavaScript", async ({ browser, baseURL }) => {
  const page = await browser.newPage({baseURL, javaScriptEnabled:false});
  try {
    await page.goto("/?variant=d");
    await expect(page.getByRole("navigation", {name:"Case study category"})).toBeHidden();
    await expect(page.getByRole("link", {name:/Read more/})).toHaveCount(3);
    await page.getByRole("link", {name:"Read more about Screen test"}).click();
    await expect(page).toHaveURL(/\/work\/screen-test$/);
    await expect(page.getByRole("heading", {name:"Production notes"})).toBeVisible();
  } finally {
    await page.close();
  }
});
