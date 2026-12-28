import { expect, test, type Locator } from "@playwright/test";

const backend = "http://127.0.0.1:54329";
const indexFailure = "The project index is temporarily unavailable.";

test.beforeEach(async ({ context, request, page }) => {
  await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  await request.post(`${backend}/__reset`);
  await page.emulateMedia({ reducedMotion: "reduce" });
});

test.afterEach(async ({ request }) => {
  await request.post(`${backend}/__reset`);
});

for (const javaScriptEnabled of [true, false]) {
  test(`ACCESS-005/012/023: native skip and reading paths with scripting ${javaScriptEnabled ? "on" : "off"}`, async ({ browser, baseURL }) => {
    const page = await browser.newPage({ baseURL, javaScriptEnabled, viewport: { width: 390, height: 844 },
      reducedMotion: "reduce" });
    try {
      for (const [path, target, link] of [["/", "#biography", "TVM President."], ["/work/screen-test", "#project", "credits"]]) {
        await page.goto(path!);
        const skip = page.getByRole("link", { name: "Skip to content" });
        await expect(skip).toHaveCSS("clip-path", "inset(50%)");
        await page.keyboard.press("Tab");
        await expect(skip).toBeFocused();
        await expect(skip).toHaveCSS("clip-path", "none");
        await expect(skip).toBeInViewport({ ratio: 1 });
        await page.keyboard.press("Enter");
        await expect(page.locator(target!)).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(page.getByRole("link", { name: link, exact: true })).toBeFocused();
      }
      await page.goto("/");
      const snapshot = await page.locator("body").ariaSnapshot();
      expect(snapshot.match(/heading "Anya Kasuri"/gu)).toHaveLength(1);
      expect(snapshot.match(/link "Anya Kasuri"/gu)).toHaveLength(1);
      expect(snapshot).not.toContain("artwork");

      const menu = page.locator("#mobile-work");
      await menu.locator("summary").press("Enter");
      await menu.getByRole("link", { name: "Contact" }).click();
      await expect(menu).not.toHaveAttribute("open");
      await expect(page.locator("#contact")).toBeInViewport();
      await expect(page.locator("#contact").getByRole("link", { name: "email" })).toHaveAttribute("href", /^mailto:/);
    } finally { await page.close(); }
  });
}

async function focusClear(link: Locator) {
  return link.evaluate(element => {
    const rect = element.getBoundingClientRect();
    const panel = element.closest("[data-focus-scroll]")?.getBoundingClientRect();
    const header = document.querySelector("header")!.getBoundingClientRect();
    const style = getComputedStyle(element);
    const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
    return rect.top - ring >= Math.max(panel?.top ?? 0, header.bottom) - 1 &&
      rect.bottom + ring <= Math.min(panel?.bottom ?? innerHeight, innerHeight) + 1 &&
      rect.left - ring >= (panel?.left ?? 0) && rect.right + ring <= (panel?.right ?? innerWidth);
  });
}

for (const width of [320, 1280]) {
  test(`ACCESS-006: long menu focus clears both edges at ${width}px without scrolling the document`, async ({ page, request }) => {
    await request.post(`${backend}/__state`, { data: { longIndex: true } });
    await page.setViewportSize({ width, height: 400 });
    await page.goto("/");
    await page.evaluate(() => document.fonts.ready);
    const toggle = page.locator("header summary:visible");
    await toggle.evaluate((element: HTMLElement) => element.focus({ preventScroll: true }));
    await page.evaluate(() => window.scrollTo(0, 250));
    const original = await page.evaluate(() => scrollY);
    await page.keyboard.press("Enter");
    const panel = page.locator(width < 1024 ? "#mobile-projects" : "#project-list");
    const first = panel.getByRole("link").first();
    const last = panel.getByRole("link").last();
    for (const link of [last, first]) {
      await link.evaluate((element: HTMLElement) => element.focus({ preventScroll: true }));
      await expect(link).toBeFocused();
      await expect.poll(() => focusClear(link)).toBe(true);
    }
    expect(await page.evaluate(() => scrollY)).toBe(original);
    await page.keyboard.press("Escape");
    await expect(toggle).toBeFocused();
  });
}

test("ACCESS-004/006: inline focus leaves the line layout intact and clears sticky navigation", async ({ page }) => {
  await page.goto("/#contact");
  await page.evaluate(() => document.fonts.ready);
  const email = page.locator("#contact").getByRole("link", { name: "email" });
  const textRects = () => email.evaluate(element => {
    const range = new Range();
    range.selectNodeContents(element);
    return [...range.getClientRects()].map(({ x, y, width, height }) => [x, y, width, height]);
  });
  const before = await textRects();
  await email.focus();
  expect(await textRects()).toEqual(before);
  await expect(email).toHaveCSS("outline-style", "solid");
  await expect(email).toHaveCSS("outline-width", "2px");
  await expect(email).toHaveCSS("outline-offset", /^-\d+px$/);

  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  const wrapped = page.locator("#biography").getByRole("link", { name: "Post-Credits Editor-in-Chief." });
  const fragments = () => wrapped.evaluate(element => {
    const range = new Range();
    range.selectNodeContents(element);
    return [...range.getClientRects()].map(({ x, y, width, height }) => [x, y, width, height]);
  });
  const beforeWrap = await fragments();
  expect(beforeWrap.length).toBeGreaterThan(1);
  await wrapped.evaluate((element: HTMLElement) => element.focus({ preventScroll: true }));
  expect(await fragments()).toEqual(beforeWrap);

  await page.goto("/work/screen-test");
  const credits = page.getByRole("link", { name: "credits" });
  const all = page.getByRole("link", { name: "All projects" });
  // Put the article link under the sticky header and move back to it by keyboard.
  await page.locator("article").evaluate(element => { element.style.paddingBottom = "100vh"; });
  await all.evaluate((element: HTMLElement) => element.focus({ preventScroll: true }));
  await page.evaluate(() => scrollTo(0, 270));
  await page.keyboard.press("Shift+Tab");
  await expect(credits).toBeFocused();
  await expect.poll(() => focusClear(credits)).toBe(true);
});

test("ACCESS-013/014: only the confirmed biography survives an outage; denial clears the snapshot", async ({ page, request }) => {
  await request.post(`${backend}/__state`, { data: { hasResume: true } });
  await page.goto("/");
  const bio = page.locator("#biography");
  await expect(bio.getByRole("link")).toHaveCount(3);
  const text = await bio.innerText();
  await request.post(`${backend}/__state`, { data: { portfolioRead: "outage" } });
  expect((await page.reload())?.status()).toBe(200);
  await expect(bio).toHaveText(text);
  await expect(bio.getByRole("link")).toHaveCount(0);
  await expect(page.getByText("Selected work is temporarily unavailable.")).toBeVisible();
  await expect(page.locator("#contact")).toContainText("Contact details are temporarily unavailable.");
  await expect(page.locator('#contact a[href="/resume"], #contact a[href^="mailto:"]')).toHaveCount(0);
  await expect(page.locator("#all-projects").getByRole("link", { name: "Screen test" })).toBeAttached();

  await request.post(`${backend}/__state`, { data: { portfolioRead: "denied" } });
  expect((await page.reload())?.status()).toBe(503);
  await expect(bio).toHaveCount(0);
  await request.post(`${backend}/__state`, { data: { portfolioRead: "outage" } });
  expect((await page.reload())?.status()).toBe(503);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Portfolio temporarily unavailable");
  await expect(page.getByRole("link", { name: "Screen test" })).toHaveAttribute("href", "/work/screen-test");
  await request.post(`${backend}/__state`, { data: { portfolioRead: "live" } });
  await page.getByRole("link", { name: "Retry" }).click();
  await expect(bio.getByRole("link")).toHaveCount(3);

  await request.post(`${backend}/__state`, { data: { failSelectedWork: true } });
  expect((await page.reload())?.status()).toBe(200);
  await expect(page.getByText("Selected work is temporarily unavailable.")).toBeVisible();
  await expect(page.locator("#contact").getByRole("link", { name: "email" })).toBeVisible();
});

test("ACCESS-015: 404 offers the directory; 503 retries the requested project", async ({ page, request }) => {
  expect((await page.goto("/work/unpublished-film"))?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Project not found");
  await expect(page.getByText("This project may have moved or been removed.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Retry" })).toHaveCount(0);
  await page.getByRole("link", { name: "All projects" }).click();
  await expect(page.locator("#all-projects")).toBeFocused();
  await request.post(`${backend}/__state`, { data: { failProject: true } });
  const response = await page.goto("/work/screen-test");
  expect(response?.status()).toBe(503);
  expect(response?.headers()["cache-control"]).toBe("no-store");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Project temporarily unavailable");
  await request.post(`${backend}/__state`, { data: { failProject: false } });
  await page.getByRole("link", { name: "Retry" }).press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Screen test");
});

test("ACCESS-016: catalogue Retry works in the archive and both menus; empty results have no Retry", async ({ page, request }) => {
  async function setOutage(failWorkIndex: boolean) {
    await request.post(`${backend}/__state`, { data: { failWorkIndex } });
  }
  await setOutage(true);
  await page.goto("/#all-projects");
  const archive = page.locator("#all-projects");
  await expect(archive.getByRole("heading")).toHaveText("All projects");
  await expect(archive.getByText(indexFailure)).toBeVisible();
  await setOutage(false);
  await archive.getByRole("link", { name: "Retry" }).click();
  await expect(page).toHaveURL(/#all-projects$/);
  await expect(archive.getByRole("link", { name: "Screen test" })).toBeVisible();

  for (const width of [1440, 320]) {
    await setOutage(true);
    await page.setViewportSize({ width, height: 740 });
    await page.goto("/work/screen-test");
    const toggle = page.locator("header summary:visible");
    const panel = page.locator(width < 1024 ? "#mobile-projects" : "#project-list");
    await toggle.press("Enter");
    await expect(panel.getByText(indexFailure)).toBeVisible();
    await setOutage(false);
    await panel.getByRole("link", { name: "Retry" }).press("Enter");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Screen test");
    await toggle.press("Enter");
    await expect(panel.getByRole("link", { name: "Screen test" })).toBeVisible();
  }

  await request.post(`${backend}/__state`, { data: { withdrawn: ["broadcast", "screen-test", "audience-stories"] } });
  await page.goto("/#all-projects");
  await expect(archive.getByRole("heading")).toHaveText("All projects (0)");
  await expect(archive.getByText("No published projects yet.")).toBeVisible();
  await expect(archive.getByRole("link", { name: "Retry" })).toHaveCount(0);
});

test("ACCESS-017/020: article image recovery keeps captions, announces state once and preserves focus", async ({ page, request }) => {
  const assetId = "00000000-0000-4000-8000-000000000771";
  const decorativeId = "00000000-0000-4000-8000-000000000772";
  const photo = { type: "image", assetId, alt: "Studio lights", caption: "A documentary caption" };
  const decorative = { type: "image", assetId: decorativeId, decorative: true, alt: "", caption: "A separate caption" };
  await request.post(`${backend}/__state`, { data: { openingBlocks: [photo, decorative, { ...decorative, caption: "" }] } });
  let finish!: () => void;
  const pending = new Promise<void>(resolve => { finish = resolve; });
  await page.route(/\/api\/publishing\/images\//, async route => {
    const url = new URL(route.request().url());
    if (!url.pathname.endsWith(assetId) || !url.searchParams.has("retry")) return route.fulfill({ status: 503 });
    await pending;
    return route.fulfill({ contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100"/></svg>' });
  });
  try {
    await page.goto("/work/broadcast");
    const figures = page.locator(".photograph");
    const first = figures.first();
    const retry = first.getByRole("button", { name: "Retry" });
    await expect(first.locator("img")).toBeHidden();
    await expect(first.getByText(photo.alt, { exact: true })).toBeVisible();
    await expect(first.getByRole("alert")).toHaveText("The image couldn’t load. Studio lights");
    await expect(first.locator("figcaption")).toHaveText(photo.caption);
    await expect(figures.nth(1).locator("figcaption")).toBeVisible();
    await expect(figures.nth(1).getByRole("button")).toHaveCount(0);
    await expect(figures.nth(2)).toBeHidden();

    await retry.press("Enter");
    await expect(first.getByRole("alert")).toBeEmpty();
    await expect(first.getByRole("status")).toHaveText("Loading image…");
    await expect(retry).toBeFocused();
    finish();
    await expect(first.getByRole("img", { name: photo.alt })).toBeVisible();
    await expect(first.getByRole("status")).toHaveText("Image loaded.");
    await expect(retry).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(retry).toBeHidden();
    await expect(first.locator("figcaption")).toHaveText(photo.caption);
  } finally { finish(); }
});

test("ACCESS-021/022: forced colours expose links and a 320px layout keeps enlarged Contact and player controls", async ({ page, request }) => {
  const copy = `Send me an email or find me on LinkedIn. ${"I make media that helps audiences see new possibilities. ".repeat(9)}See my résumé.`;
  await request.post(`${backend}/__state`, { data: { contactMessage: copy, hasResume: true } });
  await page.emulateMedia({ reducedMotion: "reduce", forcedColors: "active" });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => { document.documentElement.style.fontSize = "200%"; }, { once: true });
  });
  await page.goto("/#contact");
  const contact = page.locator("#contact");
  await expect(contact.locator("p").first()).toHaveText(copy);
  await expect(contact.getByRole("link", { name: "email" })).toHaveCSS("text-decoration-line", "underline");
  await expect(contact.getByRole("link", { name: "résumé" })).toHaveAttribute("href", "/resume");
  await expect(page.locator(".artwork")).toBeHidden();
  const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth === innerWidth);
  expect(await noOverflow()).toBe(true);
  await page.locator("#mobile-work summary").press("Enter");
  await page.keyboard.press("Tab");
  const first = page.locator("#mobile-projects").getByRole("link").first();
  await expect(first).toBeFocused();
  await expect.poll(() => focusClear(first)).toBe(true);
  expect(await noOverflow()).toBe(true);
  await page.keyboard.press("Escape");

  await page.goto("/work/audience-stories");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("everything in between");
  const controls = page.locator(".video-player__controls");
  await expect(controls.getByRole("button", { name: "Playback settings" })).toBeVisible();
  await expect(controls.getByRole("button", { name: "Fullscreen" })).toBeVisible();
  await expect(controls.getByRole("slider")).toBeVisible();
  await expect(controls.locator(".video-player__time")).toHaveCSS("font-size", "28px");
  expect(await noOverflow()).toBe(true);
});
