import { expect, test } from "@playwright/test";

test.beforeEach(async ({ context }) => {
  await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
});

test("NAV-001–003/INDEX-002–003: shared type, edges and current project survive reflow", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/work/screen-test");
  await page.evaluate(() => document.fonts.ready);
  const header = page.getByRole("banner");
  const name = header.getByRole("link", { name: "Anya Kasuri" });
  const contact = header.getByRole("link", { name: "Contact" });

  for (const width of [320, 390, 639, 640, 768, 1023, 1024, 1440, 1920, 2560]) {
    await page.setViewportSize({ width, height: 800 });
    const toggle = header.locator("summary:visible");
    const phone = width < 640;
    const desktop = width >= 1024;
    await expect(header).toHaveCSS("height", phone ? "56px" : "48px");
    await expect(header).toHaveCSS("color", "rgb(0, 0, 0)");
    await expect(toggle).toHaveCSS("font-family", /Inter Variable/);
    await expect(toggle).toHaveCSS("font-size", "16px");
    await expect(toggle).toHaveCSS("letter-spacing", /^(normal|0px)$/);
    await expect(name).toHaveCSS("font-family", /Source Serif 4 Variable/);
    await expect(name).toHaveCSS("font-size", phone ? "22px" : "24px");
    await expect(name).toHaveCSS("letter-spacing", phone ? "-0.44px" : "-0.48px");

    const left = (await toggle.boundingBox())!;
    const middle = (await name.boundingBox())!;
    const right = (await contact.boundingBox())!;
    expect(middle.x + middle.width / 2).toBeCloseTo(width / 2, 1);
    expect(middle.x - left.x - left.width).toBeGreaterThanOrEqual(7.99);
    expect(right.x - middle.x - middle.width).toBeGreaterThanOrEqual(7.99);

    const chevron = () => toggle.evaluate(el => {
      const style = getComputedStyle(el, "::after");
      return { rotation: style.rotate, clip:style.clipPath };
    });
    expect(await chevron()).toMatchObject({rotation:"45deg", clip:expect.stringContaining("1.6px")});
    await toggle.focus();
    await page.keyboard.press("Enter");
    expect((await chevron()).rotation).toBe("-135deg");
    const index = page.locator(desktop ? "#project-list" : "#mobile-projects");
    const current = index.getByRole("link", { name: "Screen test" });
    await expect(current).toHaveAttribute("aria-current", "page");
    await expect(current.locator("span")).toHaveCSS("text-decoration-line", "underline");
    await expect(current).toHaveCSS("font-size", phone ? "22px" : "24px");
    await expect(index.getByRole("heading").first()).toHaveCSS("font-size", "16px");
    if (desktop) {
      await expect(index).toHaveCSS("border-top-color", "rgb(227, 225, 229)");
      const movingRule = await index.evaluate(el => getComputedStyle(el.parentElement!, "::after").borderBottom);
      expect(movingRule).toBe("1px solid rgb(227, 225, 229)");
    }
    await page.keyboard.press("Escape");
    await expect(toggle).toBeFocused();
  }
});

test("RESP-001/004: an 8px inset fits before two rows, using fallback faces at 200%", async ({ page }) => {
  await page.route("**/*.woff2*", route => route.abort());
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/work/screen-test");
  await page.evaluate(() => document.fonts.ready);
  const header = page.getByRole("banner");
  const toggle = header.locator("summary:visible");
  const name = header.getByRole("link", { name: "Anya Kasuri" });
  const contact = header.getByRole("link", { name: "Contact" });
  const [left, middle, right] = await Promise.all([toggle.boundingBox(), name.boundingBox(), contact.boundingBox()]);
  const compactWidth = Math.ceil(middle!.width + 2 * (Math.max(left!.width, right!.width) + 16));
  await page.setViewportSize({ width: compactWidth, height: 844 });
  await expect(header).toHaveCSS("padding-left", "8px");
  await expect(header).toHaveCSS("height", "56px");
  await page.setViewportSize({ width: 320, height: 740 });
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await expect(toggle).toHaveCSS("font-size", "32px");
  await expect(name).toHaveCSS("font-size", "44px");
  await expect(header).toHaveCSS("height", "224px");
  expect((await name.boundingBox())!.y).toBeLessThan((await toggle.boundingBox())!.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await toggle.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.locator("#mobile-projects").getByRole("link").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
});

test("NAV-011/013: scrolling dismisses only the hover disclosure; a short sheet keeps Contact reachable", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 600 });
  await page.goto("/");
  const rail = page.locator("#work-index summary");
  await rail.hover();
  await expect(rail).toHaveAttribute("aria-expanded", "true");
  await page.mouse.wheel(0, 240);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
  await expect(rail).toHaveAttribute("aria-expanded", "false");
  await page.mouse.move(1400, 550);
  await rail.click();
  await expect(rail).toHaveAttribute("aria-expanded", "true");
  await page.mouse.move(1400, 550);
  const pinnedAt = await page.evaluate(() => {
    const before = scrollY;
    scrollBy(0, 240);
    return before;
  });
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(pinnedAt);
  await expect(rail).toHaveAttribute("aria-expanded", "true");

  await page.setViewportSize({ width: 844, height: 390 });
  await expect(rail).toHaveAttribute("aria-expanded", "false");
  const summary = page.locator("#mobile-work summary");
  await summary.click();
  await expect(page.locator("main")).toHaveJSProperty("inert", true);
  await expect(page.locator("#mobile-work .sheet").getByRole("link", { name: "Contact" })).toBeInViewport();
  await page.setViewportSize({ width: 1440, height: 600 });
  await expect(page.locator("main")).toHaveJSProperty("inert", false);
});

for (const activation of ["click", "Enter", "Space"] as const) {
  test(`INTERACT-001: ${activation} pins a desktop hover disclosure, then closes it`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const toggle = page.locator("#work-index summary");
    const activate = () => activation === "click" ? toggle.click() : toggle.press(activation);
    await toggle.hover();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await activate();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(toggle).toBeFocused();
    await page.evaluate(() => scrollBy(0, 100));
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await activate();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(toggle).toBeFocused();
  });
}

test("INTERACT-003: Escape closes player settings before the desktop hover disclosure", async ({ page }) => {
  const backend = "http://127.0.0.1:54329";
  await page.route(`${backend}/film.m3u8`, route => route.fulfill({
    contentType: "application/vnd.apple.mpegurl",
    headers: { "Access-Control-Allow-Origin": "*" },
    body: [
      "#EXTM3U",
      "#EXT-X-STREAM-INF:BANDWIDTH=450000,RESOLUTION=256x144",
      "nav-variant-144.m3u8",
      "#EXT-X-STREAM-INF:BANDWIDTH=1600000,RESOLUTION=480x270",
      "nav-variant-270.m3u8",
      "",
    ].join("\n"),
  }));
  // The master playlist supplies the settings; no video segment is needed.
  const variants = Promise.withResolvers<void>();
  await page.route(`${backend}/nav-variant-*.m3u8`, async route => {
    await variants.promise;
    await route.abort();
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  try {
    await page.goto("/work/broadcast");
    const toggle = page.locator("#work-index summary");
    const player = page.locator(".video-player");
    const settings = player.getByRole("button", { name: "Playback settings" });
    const quality = player.getByRole("menu", { name: "Video quality" });
    await player.getByRole("button", { name: "Play from poster" }).press("Enter");
    await expect(settings).toBeEnabled();
    await settings.evaluate((element: HTMLElement) => {
      element.focus({ preventScroll: true });
      const controls = element.closest(".video-player__controls")!;
      window.scrollBy(0, controls.getBoundingClientRect().top - 100);
    });
    await page.keyboard.press("Enter");
    await expect(quality).toBeVisible();
    const focusedOption = quality.locator(":focus");
    await expect(focusedOption).toBeInViewport({ ratio: 1 });
    await expect.poll(() => focusedOption.evaluate(element => {
      const rect = element.getBoundingClientRect();
      const header = document.querySelector("header")!.getBoundingClientRect();
      return rect.top >= header.bottom && rect.bottom <= window.innerHeight;
    })).toBe(true);
    const { x, y, width, height } = (await toggle.boundingBox())!;
    await page.mouse.move(x + width / 2, y + height / 2);
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(quality).toBeHidden();
    await expect(settings).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(settings).toBeFocused();
  } finally {
    variants.resolve();
  }
});

test("FOCUS-004: moving inside the same hit area takes the underline back from keyboard focus", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/work/screen-test");
  await page.evaluate(() => document.fonts.ready);
  const projects = page.locator("#work-index summary");
  const name = page.locator(".site-name");
  const contact = page.locator("header .contact");
  const marker = page.locator(".nav-underline");
  const start = () => marker.evaluate(element => parseFloat(element.style.getPropertyValue("--start")));
  const under = async (label: typeof contact) => {
    const { x } = (await label.locator("span").boundingBox())!;
    await expect.poll(start).toBeCloseTo(x, 0);
  };
  await contact.hover();
  await under(contact);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", {name:"Skip to content"})).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(projects).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(name).toBeFocused();
  await under(name);
  const { x, y, width, height } = (await contact.boundingBox())!;
  await page.mouse.move(x + width / 2 + 2, y + height / 2);
  await under(contact);
  await expect(name).toBeFocused();
  await page.mouse.move(1000, 200);
  await expect(marker).toHaveCSS("opacity", "0");

  await page.keyboard.press("Shift+Tab");
  await expect(projects).toBeFocused();
  await page.keyboard.press("Space");
  await contact.hover();
  await under(projects);
});
test("VERIFY-010: rotation keeps the mobile directory and Contact clear of safe areas", async ({ page }) => {
  const session = await page.context().newCDPSession(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const toggle = page.locator("#mobile-work summary");
  await toggle.press("Enter");
  for (const [width, height, inset] of [[844, 390, 48], [390, 844, 0]] as const) {
    await session.send("Emulation.setSafeAreaInsetsOverride", { insets: { left: inset, right: inset, bottom: 24 } });
    await page.setViewportSize({ width, height });
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator(".sheet")).toHaveCSS("padding-bottom", "24px");
    for (const target of [toggle, page.locator(".sheet a").first(), page.locator(".sheet a").last()]) {
      const box = await target.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(inset);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width - inset);
      expect(box!.y + box!.height).toBeLessThanOrEqual(height - 24);
    }
  }
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
});
