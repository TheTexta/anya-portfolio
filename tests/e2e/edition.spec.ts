import { expect, test } from "@playwright/test";

const backend = "http://127.0.0.1:54329";
test.beforeEach(async ({ request }) => {
  await request.post(`${backend}/__reset`);
});
test.afterEach(async ({ request }) => {
  await request.post(`${backend}/__reset`);
});

test("ACCESS-018: Selected work reserves a known portrait before it decodes", async ({ page, request }) => {
  const assetId = "00000000-0000-4000-8000-000000000002";
  await request.post(`${backend}/__state`, { data: { openingBlocks: [
    { type: "image", assetId, alt: "Portrait", dimensions: { width: 512, height: 1024 } },
  ] } });
  const loaded = Promise.withResolvers<void>();
  await page.route(`**/api/publishing/images/${assetId}`, async route => {
    await loaded.promise;
    await route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="1024"/>' });
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  const image = page.locator("#selected-works img").first();
  await page.evaluate(() => document.fonts.ready);
  const before = await image.boundingBox();
  loaded.resolve();
  await image.evaluate((img: HTMLImageElement) => img.decode());
  const after = await image.boundingBox();
  expect(before?.height).toBeCloseTo(after!.height, 1);
  expect(after!.height).toBeCloseTo(after!.width * 2, 1);
});

test("VERIFY-009: supporting stories pair at 36rem independent of viewport width", async ({ page, request }) => {
  await request.post(`${backend}/__state`, { data: { landscape: true } });
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.goto("/#selected-works");
  const section = page.locator("#selected-works");
  await expect(section.locator("img").last()).toHaveJSProperty("naturalWidth", 16);
  for (const width of [575, 576, 577, 575]) {
    await section.evaluate((el, px) => {
      el.style.boxSizing = "content-box";
      el.style.width = `${px}px`;
    }, width);
    await expect(section).toHaveCSS("width", `${width}px`);
    const left = await section.locator("#study-2").boundingBox();
    const right = await section.locator("#study-3").boundingBox();
    if (width < 576) expect(right!.y).toBeGreaterThanOrEqual(left!.y + left!.height);
    else {
      expect(right!.y).toBeCloseTo(left!.y, 1);
      expect(right!.x).toBeGreaterThan(left!.x + left!.width);
    }
  }
});

test("the feature and uncropped pair follow their visible frames across breakpoints", async ({ page, request }) => {
  await request.post(`${backend}/__state`, { data: { landscape: true } });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?variant=e#selected-works");
  await page.evaluate(() => document.fonts.ready);
  const work = page.locator("#selected-works");
  await expect(work.locator("article a")).toHaveCount(3);
  await expect(work.locator(".excerpt").first()).toHaveText("Our crew followed the story across campus.");
  await expect(work.locator("h3 a").first()).toHaveCSS("text-decoration-style", "dotted");
  await expect(work.locator("img").last()).toHaveJSProperty("naturalWidth", 16);
  for (const width of [1360, 1440, 1025, 1024, 1023, 768, 672, 671, 641, 640, 639, 390, 320]) {
    await page.setViewportSize({width, height:1000});
    const { lead, left, right, titles, caption, bio, bar, actions, overflow } = await page.evaluate(() => {
      const rect = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      const boxes = (selector: string) => [...document.querySelectorAll(selector)].filter(el => el.clientWidth)
        .map(el => el.getBoundingClientRect());
      return {
        lead:rect("#study-1 img"), left:rect("#study-2 img"), right:rect("#study-3 img"),
        titles:boxes("#selected-works h3"), caption:rect("#study-1 .caption"), bio:rect(".biography"),
        bar:rect("header"), actions:boxes("header .nav-action"), overflow:document.documentElement.scrollWidth - innerWidth,
      };
    });
    expect(overflow).toBe(0);
    expect(bar.height).toBe(width < 640 ? 56 : 48);
    expect(actions[0]!.right).toBeLessThan(actions[1]!.left);
    expect(actions[1]!.right).toBeLessThan(actions[2]!.left);
    expect(actions[1]!.left + actions[1]!.right).toBeCloseTo(width, 0);
    expect(left.width / left.height).toBeCloseTo(1920 / 816, 3);
    expect(right.width / right.height).toBeCloseTo(16 / 9, 3);
    if (width >= 1024) {
      expect(caption.left).toBeCloseTo(bio.left, 0);
      expect(lead.left - caption.right).toBeCloseTo(48, 0);
      expect(lead.width).toBeCloseTo((bio.width - 48) * .6, 0);
      expect(lead.top + lead.bottom).toBeCloseTo(caption.top + caption.bottom, 0);
    } else {
      expect(lead.left).toBe(width < 640 ? 16 : 32);
      expect(caption.top - lead.bottom).toBeCloseTo(16, 0);
    }
    if (width >= 640) {
      expect(right.left - left.right).toBeCloseTo(24, 0);
      expect(left.height).toBeCloseTo(right.height, 0);
      expect(titles[1]!.top).toBeCloseTo(titles[2]!.top, 0);
      if (width === 1360) {
        expect(left.x).toBe(128);
        expect(left.width).toBeCloseTo(615.2, 0);
        expect(right.x).toBeCloseTo(767.2, 0);
        expect(right.height).toBeCloseTo(261.5, 0);
      }
    } else {
      for (const frame of [lead, left, right]) expect(frame.width).toBe(width - 32);
      expect(right.top).toBeGreaterThan(titles[1]!.bottom);
    }
  }
  await work.getByRole("link", {name:"All projects"}).click();
  await expect(page.locator("html")).toHaveCSS("scroll-behavior", "auto");
  await expect(page.locator("#all-projects")).toBeFocused();
  expect((await page.locator("#all-projects").boundingBox())!.y).toBeCloseTo(64, 0);
  const archivedProject = page.locator("#all-projects a").first();
  await archivedProject.click();
  await page.goBack();
  await expect(archivedProject).toBeFocused();
  await expect(page.locator("#mobile-work")).not.toHaveAttribute("open", "");
  await expect(page.locator("#all-projects")).toBeInViewport();
});

test("WORK-004/006: portrait, extreme ratios and missing stills stack, and a long excerpt stops at four lines", async ({page, request}) => {
  await request.post(`${backend}/__state`, {data:{landscape:true, projectDetails:{homepageExcerpt:"A long sentence. ".repeat(32)}}});
  await page.emulateMedia({reducedMotion:"reduce"});
  let width = 80;
  await page.route("**/poster.png?wide", route => width ? route.fulfill({
    contentType:"image/svg+xml", body:`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="100"/>`,
  }) : route.abort());
  for (width of [80, 110, 200, 0]) {
    await page.goto(`/?poster=${width}#selected-works`);
    await page.evaluate(() => document.fonts.ready);
    const excerpt = page.locator("#study-1 .excerpt");
    expect(await excerpt.evaluate(el => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight))).toBeCloseTo(4, 1);
    const right = page.locator("#study-3");
    await right.scrollIntoViewIfNeeded();
    if (width) await expect(right.locator("img")).toHaveJSProperty("naturalWidth", width);
    else await expect(right.locator(".study-media")).toBeHidden();
    const left = page.locator("#study-2");
    const stories = page.locator(".stories");
    if (width === 200) {
      await expect.poll(async () => (await right.boundingBox())!.x).toBeGreaterThan((await left.boundingBox())!.x);
    } else {
      await expect.poll(async () => (await left.boundingBox())!.width).toBe((await stories.boundingBox())!.width);
      expect((await right.boundingBox())!.y).toBeGreaterThan((await left.boundingBox())!.y);
    }
  }
});

test("All projects scrolls like Contact and focuses the archive below the bar", async ({page}) => {
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.goto("/#selected-works");
  await page.evaluate(() => document.fonts.ready);
  const archive = page.locator("#all-projects");
  await page.locator(".edition-heading a").click();
  await expect(archive).toBeFocused();
  await expect(page.locator("html")).toHaveCSS("scroll-behavior", "smooth");
  await expect.poll(async () => (await archive.boundingBox())!.y).toBeCloseTo(56, 0);
  await page.locator("header .contact").click();
  await expect(page.locator("#contact")).toBeFocused();
  await expect(page.locator("html")).toHaveCSS("scroll-behavior", "smooth");
  await expect(page.locator("footer")).toBeInViewport({ratio:.97});
});

test("the archive survives empty slots, omitted groups, long names and a failed still", async ({ page, request }) => {
  await page.emulateMedia({reducedMotion:"reduce"});
  const seed = async (data: object) => {
    await request.post(`${backend}/__state`, {data});
    await page.goto("/");
  };
  const articles = page.locator("#selected-works article");
  await seed({ selections: [], extraCategory: true });
  await expect(page.locator("#selected-works")).toHaveCount(0);
  await expect(page.locator("#all-projects h2")).toHaveText("All projects (4)");
  const groups = page.locator("#all-projects section");
  expect((await groups.last().boundingBox())!.y).toBeGreaterThan((await groups.first().boundingBox())!.y);
  await page.setViewportSize({width:320, height:800});
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await seed({ selections:[null,"screen-test"], extraCategory:false, withdrawn:["broadcast"] });
  await expect(articles).toHaveCount(1);
  await expect(articles).toHaveAttribute("id", "study-2");
  await expect(articles).toContainText("Read the credits.");
  await expect(groups).toHaveCount(2);
  await page.setViewportSize({width:1360, height:1000});
  await seed({ selections:[null,"screen-test","audience-stories"] });
  await expect(articles).toHaveCount(2);
  expect((await articles.last().boundingBox())!.width).toBe(1104);
  await page.route("**/poster.png?audience", route => route.abort());
  await page.reload();
  await articles.last().scrollIntoViewIfNeeded();
  await expect(articles.last().locator(".study-media")).toBeHidden();
  await expect(articles.last().locator(".excerpt")).toBeVisible();
  await expect(articles.last().locator("a")).toHaveAttribute("href", "/work/audience-stories");
  await seed({ withdrawn:["broadcast","screen-test","audience-stories"] });
  await expect(page.locator("#selected-works, a[href='#all-projects']")).toHaveCount(0);
  const archive = page.locator("#all-projects");
  await expect(archive.getByRole("heading", { name: "All projects (0)" })).toBeVisible();
  await expect(archive.getByText("No published projects yet.")).toBeVisible();
  await page.locator("#work-index summary").click();
  await expect(page.locator("#project-list")).toHaveText("No published projects yet.");
  await seed({ withdrawn:[], failWorkIndex:true });
  await expect(articles).toHaveCount(2);
  await expect(page.locator("a[href='#all-projects']")).toHaveCount(0);
  await expect(archive.getByRole("heading", { name: "All projects", exact: true })).toBeVisible();
  await expect(archive.getByText("The project index is temporarily unavailable.")).toBeVisible();
  await page.locator("#work-index summary").click();
  await expect(page.locator("#project-list p")).toHaveText("The project index is temporarily unavailable.");
  await expect(page.locator("#project-list").getByRole("link", {name:"Retry"})).toBeVisible();
});

test("previews warm before hover, and a late frame cannot take over from the selected film", async ({ page, request }) => {
  await request.post(`${backend}/__state`, { data: { landscape: true } });
  let finish!: () => void;
  const delayed = new Promise<void>(resolve => { finish = resolve; });
  let requests = 0;
  await page.route("**/*.m3u8", async route => {
    requests++;
    await delayed;
    await route.fulfill({ status:503 });
  });
  try {
    await page.goto("/#selected-works", { waitUntil:"domcontentloaded" });
    const films = page.locator("#selected-works video");
    await expect.poll(() => requests).toBe(3);
    await expect(films).toHaveCount(3);
    await page.locator("#study-2").hover();
    await page.locator("#study-3").hover();
    await page.mouse.move(4, 200);
    // Simulate first frames arriving out of order while the network is held.
    for (const i of [2, 0, 1]) {
      await films.nth(i).evaluate(video => video.dispatchEvent(new Event("playing")));
    }
    await expect(films.nth(2)).toHaveCSS("opacity", "1");
    for (const i of [0, 1]) {
      await expect(films.nth(i)).toHaveCSS("opacity", "0");
      await expect(films.nth(i)).toHaveJSProperty("paused", true);
    }
    await page.emulateMedia({reducedMotion:"reduce"});
    await page.locator("#study-1").hover();
    await expect(films).toHaveCount(0);
    await expect(page.locator("#study-1 img")).toBeVisible();
  } finally {
    finish();
  }
});

test("touch opens the sheet locally, releases it on close and follows a still in one tap", async ({browser, baseURL}) => {
  const page = await browser.newPage({baseURL, hasTouch:true, isMobile:true, viewport:{width:390,height:844}, deviceScaleFactor:3});
  try {
    await page.goto("/");
    const marker = page.locator(".nav-underline");
    const toggle = page.locator("#mobile-work summary");
    await expect(marker).toHaveCSS("opacity", "0");
    await toggle.tap();
    await expect(marker).toHaveCSS("opacity", "1");
    expect(await marker.evaluate(el => el.getBoundingClientRect().height * devicePixelRatio)).toBeCloseTo(4, 4);
    await expect(page.locator("#mobile-work")).not.toHaveAttribute("data-transitioning", "");
    await toggle.locator(".menu-close").tap();
    await expect(page.locator("main")).toHaveJSProperty("inert", false);
    await expect(marker).toHaveCSS("opacity", "0");
    await page.locator("#study-1 .study-media").scrollIntoViewIfNeeded();
    const frame = (await page.locator("#study-1 img").boundingBox())!;
    await page.touchscreen.tap(frame.x + frame.width / 2, frame.y + frame.height / 2);
    await expect(page).toHaveURL("/work/broadcast");
  } finally {
    await page.close();
  }
});

test("enlarged text reflows without obscuring header actions", async ({page}) => {
  await page.setViewportSize({width:320,height:740});
  await page.goto("/");
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await expect(page.getByRole("banner")).toHaveCSS("height", "224px");
  const [projects, home, contact] = await page.locator(".nav-action:visible").evaluateAll(nodes =>
    nodes.map(el => el.getBoundingClientRect()));
  expect(home!.bottom).toBeLessThanOrEqual(projects!.top);
  expect(contact!.left - projects!.right).toBeGreaterThanOrEqual(8);
  expect(projects!.left).toBe(8);
  await expect(page.locator("#mobile-work summary")).toHaveCSS("font-size", "32px");
  await expect(page.locator(".site-name")).toHaveCSS("font-size", "44px");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test("a late non-widescreen still does not displace the Contact fragment", async ({page}) => {
  let respond!: () => void;
  const reading = new Promise<void>(resolve => { respond = resolve; });
  await page.route("**/poster.png?audience", async route => {
    await reading;
    await route.continue();
  });
  await page.goto("/#contact");
  await expect(page.locator("footer")).toBeInViewport({ratio:.97});
  respond();
  await expect(page.locator("#study-3 img")).toHaveJSProperty("naturalWidth", 4);
  await expect(page.locator("footer")).toBeInViewport({ratio:.97});
});
