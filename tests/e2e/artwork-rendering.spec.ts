import { expect, test, type Page } from "@playwright/test";

test.use({launchOptions: {args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]}});

async function observeInk(page: Page) {
  await page.addInitScript(() => {
    const uniforms = new WeakMap<WebGLUniformLocation, string>();
    const {getUniformLocation, uniform1f} = WebGL2RenderingContext.prototype;
    WebGL2RenderingContext.prototype.getUniformLocation = function (program, name) {
      const location = getUniformLocation.call(this, program, name);
      if (location) uniforms.set(location, name);
      return location;
    };
    WebGL2RenderingContext.prototype.uniform1f = function (location, value) {
      const name = location && uniforms.get(location);
      if (name === "uTime" || name === "uHover") {
        document.querySelector("#folded-stripes")?.setAttribute(`data-${name.toLowerCase()}`, String(value));
      }
      uniform1f.call(this, location, value);
    };
  });
}

test("a context loss instantly reveals the matching poster and restores live ink", async ({page}) => {
  await page.emulateMedia({reducedMotion: "reduce"});
  await page.goto("/");
  const canvas = page.locator("#folded-stripes");
  await expect(canvas).toBeVisible();
  await canvas.evaluate(node => {
    if (!(node instanceof HTMLCanvasElement)) throw new Error("Expected the artwork canvas");
    const extension = node.getContext("webgl2")?.getExtension("WEBGL_lose_context");
    if (!extension) throw new Error("The local browser must allow context loss");
    node.addEventListener("webglcontextlost", () => {
      node.dataset.lossVisibility = getComputedStyle(node).visibility;
      // The browser disallows restore during the loss event itself.
      node.addEventListener("test-restore", () => extension.restoreContext(), {once: true});
    }, {once: true});
    extension.loseContext();
  });
  await expect(canvas).toHaveAttribute("data-loss-visibility", "hidden");
  await expect(canvas).toBeHidden();
  await expect(page.locator(".artwork > div")).toHaveCSS("background-image", /marbled-disc\./);
  await canvas.dispatchEvent("test-restore");
  await expect(canvas).toBeVisible();
});

test("without WebGL the wordmark's poster sweeps on scroll and stays still with reduced motion", async ({page}) => {
  await page.setViewportSize({width: 768, height: 844});
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = new Proxy(HTMLCanvasElement.prototype.getContext, {
      apply(target, context, args) {
        return args[0] === "webgl2" ? null : Reflect.apply(target, context, args);
      },
    });
  });
  await page.goto("/");
  await expect(page.locator("#folded-stripes")).toBeHidden();
  const name = page.locator("#portfolio-name");
  await expect(name).toBeVisible();
  const opacity = () => name.evaluate(node => getComputedStyle(node, "::after").opacity);
  expect(await opacity()).toBe("0");
  await page.locator(".biography").evaluate(node => window.scrollBy(0, node.getBoundingClientRect().bottom - document.querySelector("header")!.offsetHeight));
  await expect.poll(opacity).toBe("0.7");
  await page.emulateMedia({reducedMotion: "reduce"});
  await expect(page.locator("body")).not.toHaveAttribute("data-opening");
  expect(await name.evaluate(node => getComputedStyle(node, "::after").content)).toBe("none");
});

test("forced colours expose a static system-colour frame with readable biography links", async ({page}) => {
  await page.emulateMedia({forcedColors: "active", reducedMotion: "no-preference"});
  await page.goto("/");
  await expect(page.locator("body")).not.toHaveAttribute("data-opening");
  await expect(page.locator(".artwork")).toBeHidden();
  const print = page.locator(".print");
  await expect(print).toHaveCSS("border-top-width", "1px");
  await expect(print).toHaveCSS("border-radius", "8px");
  const link = page.locator(".biography a").first();
  await link.focus();
  await expect(link).toBeFocused();
  const colours = await link.evaluate(node => ({
    background: getComputedStyle(document.querySelector(".print")!).backgroundColor,
    link: getComputedStyle(node).color,
    text: getComputedStyle(node.parentElement!).color,
  }));
  expect(colours.text).not.toBe(colours.background);
  expect(colours.link).not.toBe(colours.background);
  await page.emulateMedia({forcedColors: "none"});
  await expect(page.locator("body")).toHaveAttribute("data-opening", "");
  await expect(page.locator("#folded-stripes")).toBeVisible();
});

test("MOTION-005/006: changing preferences keeps the reading position and does not reopen the print", async ({page}) => {
  await observeInk(page);
  await page.goto("/");
  const canvas = page.locator("#folded-stripes");
  const time = async () => Number(await canvas.getAttribute("data-utime"));
  await expect.poll(time).toBeGreaterThan(0.1);
  const project = page.locator("#study-1 h3");
  await expect(page.locator("#study-1 img")).toHaveJSProperty("naturalWidth", 16);
  await page.evaluate(() => document.fonts.ready);
  const position = () => project.evaluate(element => element.getBoundingClientRect().top);
  await project.evaluate(element => window.scrollBy({
    top: element.getBoundingClientRect().top - 180,
    behavior: "instant",
  }));
  await expect.poll(position).toBeCloseTo(180, 0);
  await page.emulateMedia({reducedMotion: "reduce"});
  const body = page.locator("body");
  await expect(body).not.toHaveAttribute("data-opening");
  await expect.poll(position).toBeCloseTo(180, 0);
  await page.evaluate(() => window.scrollTo({top: 0, behavior: "instant"}));
  await expect(canvas).toBeVisible();
  const frozen = await time();
  expect(frozen).toBeGreaterThan(0.1);
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 300)));
  expect(await time()).toBe(frozen);

  await page.emulateMedia({reducedMotion: "no-preference"});
  await expect.poll(time).toBeGreaterThan(frozen);
  await expect(body).not.toHaveAttribute("data-opening");
});

test("INTERACT-004: Back preserves the settled introduction after a live preference change", async ({page}) => {
  await page.goto("/");
  await expect(page.locator("body")).toHaveAttribute("data-opening");
  await page.emulateMedia({reducedMotion:"reduce"});
  await expect(page.locator("body")).not.toHaveAttribute("data-opening");
  await page.emulateMedia({reducedMotion:"no-preference"});
  const link = page.locator("#study-2 h3 a");
  await page.evaluate(() => document.fonts.ready);
  await link.evaluate(el => scrollBy(0, el.getBoundingClientRect().top - 180));
  const position = () => link.evaluate(el => el.getBoundingClientRect().top);
  await expect.poll(position).toBeCloseTo(180, 0);
  await link.evaluate((el:HTMLAnchorElement) => el.click());
  await expect(page).toHaveURL("/work/screen-test");
  await page.goBack();
  await expect(link).toBeFocused();
  await expect(page.locator("body")).not.toHaveAttribute("data-opening");
  await expect.poll(position).toBeCloseTo(180, 0);
});

test("MOTION-006: the artwork clock suspends in a hidden document and resumes without advancing through the gap", async ({page}) => {
  await observeInk(page);
  await page.goto("/");
  const canvas = page.locator("#folded-stripes");
  const time = async () => Number(await canvas.getAttribute("data-utime"));
  await expect.poll(time).toBeGreaterThan(0.1);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {configurable: true, value: true});
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const paused = await time();
  await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 350)));
  expect(await time()).toBe(paused);
  const resumed = await canvas.evaluate(node => new Promise<number>(resolve => {
    const {drawElements} = WebGL2RenderingContext.prototype;
    WebGL2RenderingContext.prototype.drawElements = function (...args) {
      drawElements.apply(this, args);
      if (this.canvas !== node) return;
      WebGL2RenderingContext.prototype.drawElements = drawElements;
      resolve(Number(node.getAttribute("data-utime")));
    };
    Object.defineProperty(document, "hidden", {configurable: true, value: false});
    document.dispatchEvent(new Event("visibilitychange"));
  }));
  expect(resumed).toBe(paused);
  await expect.poll(time).toBeGreaterThan(paused);
});

test.describe("artwork on a touch-capable tablet", () => {
  test.use({hasTouch: true, viewport: {width: 768, height: 844}});

  test("touch leaves the ink alone, hover eases only on the print, and offscreen ink pauses", async ({page}) => {
    await observeInk(page);
    await page.goto("/");
    const canvas = page.locator("#folded-stripes");
    const sample = async (name: string) => Number(await canvas.getAttribute(`data-${name}`));
    await expect.poll(() => sample("utime")).toBeGreaterThan(0);
    await page.touchscreen.tap(32, 100);
    const time = await sample("utime");
    await expect.poll(() => sample("utime")).toBeGreaterThan(time + 0.1);
    expect(await sample("uhover")).toBe(0);

    await page.mouse.move(32, 100);
    await expect.poll(() => sample("uhover")).toBeGreaterThan(0.4);
    await page.mouse.move(300, 20);
    await expect.poll(() => sample("uhover")).toBeLessThan(0.01);

    await page.locator("#mobile-work summary").click();
    await expect(page.locator("#mobile-work")).toHaveAttribute("open", "");
    const whileOpen = await sample("utime");
    await expect.poll(() => sample("utime")).toBeLessThanOrEqual(whileOpen + 0.1);
    await page.keyboard.press("Escape");
    await expect.poll(() => sample("utime")).toBeGreaterThan(whileOpen + 0.1);

    await page.locator("#selected-works").evaluate(node => window.scrollBy(0, node.getBoundingClientRect().top - innerHeight - 12));
    await expect(page.locator(".artwork")).toHaveAttribute("style", /--name-sweep: 1;/);
    const duringHold = await sample("utime");
    await expect.poll(() => sample("utime")).toBeGreaterThan(duringHold + 0.1);

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect.poll(() => canvas.evaluate(node => node.getBoundingClientRect().bottom)).toBeLessThan(0);
    const offscreen = await sample("utime");
    await page.evaluate(() => new Promise(resolve => setTimeout(resolve, 250)));
    expect(await sample("utime")).toBeLessThanOrEqual(offscreen + 0.1);
  });
});
