import { expect, test } from "@playwright/test";

const backend = "http://127.0.0.1:54329";

test.beforeEach(async ({ request }) => {
  await request.post(`${backend}/__reset`);
});

test("the introduction loads the lead still, then prepares the lead film before the other films", async ({ page }) => {
  const manifests = new Set<string>();
  await page.route(`${backend}/*.m3u8`, route => {
    manifests.add(new URL(route.request().url()).pathname);
    return route.abort();
  });
  let showPoster!: () => void;
  const pending = new Promise<void>(resolve => { showPoster = resolve; });
  await page.route(`${backend}/poster.png`, async route => {
    await pending;
    await route.continue();
  });
  const section = page.locator("#selected-works");
  const lead = section.locator("img").first();
  const frame = () => lead.evaluate(img => img.getBoundingClientRect().height);
  let reserved: number;
  try {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.evaluate(() => document.fonts.ready);
    await expect(lead).toHaveAttribute("fetchpriority", "high");
    await expect(lead).toHaveAttribute("loading", "eager");
    await expect(lead).toHaveJSProperty("naturalWidth", 0);
    reserved = await frame();
    expect(reserved).toBeGreaterThan(0);
  } finally {
    showPoster();
  }
  await expect(lead).toHaveJSProperty("naturalWidth", 16);
  expect(await frame()).toBeCloseTo(reserved, 1);
  await expect(section).not.toBeInViewport();
  await expect(section.locator("video")).toHaveCount(0);
  expect(manifests.size).toBe(0);

  await section.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top - innerHeight - 200));
  await expect(section).not.toBeInViewport();
  await expect.poll(() => [...manifests]).toEqual(["/film.m3u8"]);
  await expect(page.locator("#study-3 video")).toHaveCount(0);
  await section.scrollIntoViewIfNeeded();
  await expect.poll(() => [...manifests]).toContain("/audience.m3u8");
});

test("Save-Data keeps stills on hover and focus and stops previews when enabled mid-page", async ({ page }) => {
  await page.addInitScript(() => {
    const connection = Object.assign(new EventTarget(), { saveData: true });
    Object.defineProperty(navigator, "connection", { value: connection });
  });
  const saveData = (enabled: boolean) => page.evaluate(value => {
    if ("connection" in navigator && navigator.connection instanceof EventTarget) {
      Object.assign(navigator.connection, { saveData: value }).dispatchEvent(new Event("change"));
    }
  }, enabled);
  const manifests: string[] = [];
  let finish!: () => void;
  const delayed = new Promise<void>(resolve => { finish = resolve; });
  await page.route(`${backend}/*.m3u8`, async route => {
    manifests.push(route.request().url());
    await delayed;
    await route.abort();
  });
  try {
    await page.goto("/#selected-works");
    const films = page.locator("#selected-works video");
    await page.locator("#study-1").hover();
    await page.locator("#study-3 a").focus();
    await expect(page.locator("#study-3 img")).toBeInViewport();
    await expect(films).toHaveCount(0);
    expect(manifests).toEqual([]);

    await saveData(false);
    await expect.poll(() => manifests.length).toBe(2);
    await expect(films).toHaveCount(2);
    await saveData(true);
    await expect(films).toHaveCount(0);
    await expect(page.locator("#study-3 img")).toBeVisible();
  } finally {
    finish();
  }
});

test.describe("desktop with a touchscreen and mouse", () => {
  test.use({ hasTouch: true });

  test("INTERACT-008: starts on stills, enables previews on deliberate input, and follows a still in one tap", async ({ page }) => {
    await page.addInitScript(() => {
      // Playwright's touchscreen removes hover capability. Keep its real
      // touch input and emulate the capabilities of an attached mouse.
      const match = window.matchMedia.bind(window);
      window.matchMedia = query => match(query.replace(/\(any-(hover: hover|pointer: fine)\)/g, "(min-width: 0px)"));
    });
    const manifests: string[] = [];
    let finish!: () => void;
    const delayed = new Promise<void>(resolve => { finish = resolve; });
    await page.route(`${backend}/*.m3u8`, async route => {
      manifests.push(new URL(route.request().url()).pathname);
      await delayed;
      await route.abort();
    });
    try {
      await page.goto("/#selected-works");
      const films = page.locator("#selected-works video");
      const lead = page.locator("#study-1");
      await expect(lead.locator("img")).toBeInViewport();
      // Layout can deliver pointerenter without any physical mouse movement.
      await lead.dispatchEvent("pointerenter", { pointerType: "mouse" });
      await expect(films).toHaveCount(0);
      expect(manifests).toEqual([]);

      await page.mouse.move(8, 320);
      await expect.poll(() => manifests).toContain("/film.m3u8");
      await expect(lead.locator("video")).toHaveCount(1);
      await page.getByRole("heading", { name: "Selected work" }).tap();
      await expect(films).toHaveCount(0);

      await page.keyboard.press("Tab");
      await expect(lead.locator("video")).toHaveCount(1);
      await expect.poll(() => manifests.filter(path => path === "/film.m3u8").length).toBe(2);
      const poster = lead.locator("img");
      await poster.scrollIntoViewIfNeeded();
      const bounds = await poster.boundingBox();
      if (!bounds) throw new Error("Expected the lead still to have a touch target");
      await page.touchscreen.tap(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      await expect(page).toHaveURL("/work/broadcast");
    } finally {
      finish();
    }
  });
});
