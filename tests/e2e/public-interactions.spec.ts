import { expect, test } from "@playwright/test";

test("CONTACT-001–004, FOOTER-001–004: the closing paragraph fills the remaining screen", async ({page}) => {
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.goto("/");
  await page.addStyleTag({content:"astro-dev-toolbar{display:none!important}"});
  await page.evaluate(() => document.fonts.ready);
  const credit = page.getByRole("link", {name:"Designed by dextery.dev"});
  for (const width of [390, 639, 640, 641, 768, 1023, 1024, 1440]) {
    await page.setViewportSize({width, height:900});
    await page.locator("header .contact").click();
    await expect(page.locator("#contact")).toBeFocused();
    const [bar, bio, region, text, footer] = await page.evaluate(() =>
      ["header", ".biography", "#contact", "#contact p", "footer"].map(selector =>
        document.querySelector(selector)!.getBoundingClientRect()));
    expect(footer!.height).toBe(width >= 1024 ? 44 : 0);
    await expect(credit).toHaveCount(width >= 1024 ? 1 : 0);
    expect(region!.height).toBe(900 - bar!.height - footer!.height);
    expect(region!.y).toBeCloseTo(bar!.bottom, 0);
    expect(text!.width).toBeCloseTo(bio!.width, 1);
    expect(text!.top - region!.top).toBeCloseTo(region!.bottom - text!.bottom, 1);
    for (const selector of [".biography", "#contact p:first-child"]) {
      await expect(page.locator(selector)).toHaveCSS("text-align", width < 640 ? "left" : "justify");
    }
  }
  await expect(credit).toHaveAttribute("href", "https://dextery.dev/");
  await expect(credit.locator("span")).toHaveCSS("text-decoration-line", "none");
  await credit.hover();
  await expect(credit.locator("span")).toHaveCSS("background-size", "100% 1px");
  expect(await credit.locator("span").evaluate(el => el.getAnimations().length)).toBe(0);
  await credit.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(credit).toBeFocused();
  await expect(credit.locator("span")).toHaveCSS("outline-width","2px");
  await expect(credit.locator("span")).toHaveCSS("outline-offset","4px");
});

test("LINK-001–005, MOTION-003/004: plain links draw left to right, then retract right, without jumping on reversal", async ({page}) => {
  await page.goto("/work/screen-test");
  const link = page.locator('article a[href="/#all-projects"] span');
  await link.evaluate(el => {
    el.addEventListener("transitionrun", () => {
      for (const animation of el.getAnimations()) animation.pause();
    });
  });
  const sample = () => link.evaluate(el => {
    const animation = el.getAnimations().find(a => a instanceof CSSTransition && a.transitionProperty === "background-size");
    if (!animation?.effect) throw new Error("Missing underline motion");
    const duration = Number(animation.effect.getTiming().duration);
    animation.currentTime = duration / 2;
    const style = getComputedStyle(el);
    return {duration, position:style.backgroundPositionX, width:parseFloat(style.backgroundSize)};
  });
  await link.hover();
  const draw = await sample();
  expect(draw).toMatchObject({duration:320, position:"0%"});
  expect(draw.width).toBeGreaterThan(0);
  expect(draw.width).toBeLessThan(100);
  await page.mouse.move(8, 200);
  const reversal = await sample();
  expect(reversal.position).toBe("0%");
  expect(reversal.width).toBeLessThan(draw.width);
  await link.evaluate(el => el.getAnimations().forEach(a => a.finish()));
  await link.hover();
  await link.evaluate(el => el.getAnimations().forEach(a => a.finish()));
  await page.mouse.move(8, 200);
  expect(await sample()).toMatchObject({duration:150, position:"100%"});
});

test("FOCUS-001–003, INTERACT-005/006: keyboard focus is immediate and fragments start the next Tab", async ({page}) => {
  await page.goto("/");
  await page.locator("header .contact").press("Enter");
  const contact = page.locator("#contact");
  await expect(contact).toBeFocused();
  await page.keyboard.press("Tab");
  const email = contact.getByRole("link", {name:"email"});
  await expect(email).toBeFocused();
  await expect(email).toHaveCSS("outline-width","2px");
  await expect(email).toHaveCSS("outline-style","solid");
  await expect(email).toHaveCSS("outline-color","rgb(0, 0, 0)");
  await expect(email).toHaveCSS("outline-offset", /^-\d+px$/);
  await expect(email).toHaveCSS("transition-duration", "0.32s, 0s, 0s");
  await expect(contact.getByRole("link", {name:"LinkedIn"})).not.toHaveAttribute("target");
  await expect(email).toBeInViewport();
  await page.locator(".site-name").press("Enter");
  await expect(page.locator("html")).toHaveCSS("scroll-behavior", "smooth");
  await expect(page.locator("#top")).toBeFocused();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", {name:"Skip to content"})).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator("#work-index summary")).toBeFocused();
  await expect(page.locator("#work-index summary span")).toHaveCSS("outline-offset","6px");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.locator("#work-index a").first()).toHaveCSS("outline-offset","3px");
  await page.keyboard.press("Escape");
  await page.locator("#study-1 h3 a").focus();
  await expect(page.locator("#study-1 h3 a")).toHaveCSS("outline-offset","4px");
  await expect(page.locator("#study-1")).toHaveCSS("outline-style","none");
  await page.goto("/work/screen-test");
  const credits = page.getByRole("link", {name:"credits"});
  await credits.focus();
  await expect(credits).toHaveCSS("outline-width","2px");
  await expect(credits).toHaveCSS("text-decoration-style","dotted");
  await expect(credits).not.toHaveAttribute("target");
});

test("INTERACT-005: returning to the top before the first frame cancels a pending Contact jump", async ({page}) => {
  await page.goto("/");
  await page.evaluate(() => {
    document.querySelector<HTMLAnchorElement>("header .contact")!.click();
    document.querySelector<HTMLAnchorElement>(".site-name")!.click();
  });
  await expect(page).toHaveURL(/#top$/);
  await page.evaluate(() => new Promise<void>(resolve => {
    let frames = 0;
    function check() {
      if (++frames === 12) resolve();
      else requestAnimationFrame(check);
    }
    requestAnimationFrame(check);
  }));
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test("INTERACT-007: a touch lights the link immediately and a scroll cancels it", async ({browser, baseURL}) => {
  const page = await browser.newPage({baseURL, hasTouch:true, viewport:{width:390,height:844}});
  try {
    await page.goto("/#contact");
    const email = page.locator("#contact a").first();
    await expect.poll(() => page.locator("#contact").evaluate(el => el.getBoundingClientRect().top)).toBeCloseTo(56,0);
    await expect(email).toBeInViewport();
    const box = (await email.boundingBox())!;
    const client = await page.context().newCDPSession(page);
    const x = box.x + box.width/2, y = box.y + box.height/2;
    await client.send("Input.dispatchTouchEvent", {type:"touchStart",touchPoints:[{x,y}]});
    await expect(email).toHaveCSS("text-decoration-color", "rgba(0, 0, 0, 0)");
    expect(await email.evaluate(el => el.getAnimations().length)).toBe(0);
    await client.send("Input.dispatchTouchEvent", {type:"touchMove",touchPoints:[{x,y:y+100}]});
    await expect(email).toHaveCSS("text-decoration-color", "rgb(0, 0, 0)");
    await client.send("Input.dispatchTouchEvent", {type:"touchEnd",touchPoints:[]});
    await expect(page.locator("#contact .ink")).toBeHidden();
    await expect(page).toHaveURL(/#contact$/);
    const marker = page.locator(".nav-underline");
    await client.send("Input.dispatchTouchEvent", {type:"touchStart",touchPoints:[{x:195,y:24}]});
    await expect(marker).toHaveCSS("opacity","1");
    await client.send("Input.dispatchTouchEvent", {type:"touchCancel",touchPoints:[]});
    await expect(marker).toHaveCSS("opacity","0");
    await expect(page).toHaveURL(/#contact$/);
  } finally { await page.close(); }
});

test("CONTACT-011–015: ink follows movement, leaves selection alone and stops under reduced motion", async ({page}) => {
  await page.goto("/#contact");
  await page.evaluate(() => document.fonts.ready);
  const ink = page.locator("#contact .ink");
  const text = page.locator("#contact p:first-child");
  await expect.poll(() => page.locator("#contact").evaluate(el => el.getBoundingClientRect().top)).toBeCloseTo(48,0);
  await expect(ink).toHaveAttribute("aria-hidden", "true");
  await expect(ink).toHaveJSProperty("inert", true);
  const box = (await text.boundingBox())!;
  const stroke = async () => {
    await page.mouse.move(box.x, box.y + 24);
    await page.mouse.move(box.x + 120, box.y + 24, {steps:4});
  };
  await stroke();
  await expect(ink).toBeVisible();
  await expect(ink.locator('span[style*="text-shadow"]').first()).toBeVisible();
  expect(await text.boundingBox()).toEqual(box);
  await page.mouse.down();
  await page.mouse.move(box.x + 255, box.y + 24, {steps:5});
  await page.mouse.up();
  expect(await page.evaluate(() => getSelection()?.toString().length)).toBeGreaterThan(0);
  await stroke();
  await expect(ink).toBeHidden();
  await page.evaluate(() => getSelection()?.removeAllRanges());
  await stroke();
  await expect(ink).toBeVisible();
  await page.emulateMedia({reducedMotion:"reduce"});
  await expect(ink).toBeHidden();
  await stroke();
  await expect(ink).toBeHidden();
  await page.emulateMedia({reducedMotion:"no-preference",forcedColors:"active"});
  await stroke();
  await expect(ink).toBeHidden();
  await page.emulateMedia({forcedColors:"none"});
  await stroke();
  await expect(ink).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(ink).toBeHidden();
  await expect(page.locator("#contact img")).toHaveCount(0);
});
