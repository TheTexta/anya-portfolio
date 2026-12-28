import { test, expect } from "@playwright/test";

test.use({launchOptions: {args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]}});

test("VERIFY-026: sustained and scrolling artwork draws under software rendering", async ({page}, info) => {
  test.setTimeout(60000);
  const session = await page.context().newCDPSession(page);
  await session.send("Performance.enable");
  const resources = async () => {
    const { metrics } = await session.send("Performance.getMetrics");
    return Object.fromEntries(metrics.filter(metric =>
      ["JSHeapUsedSize", "TaskDuration", "LayoutCount", "Nodes"].includes(metric.name)
    ).map(metric => [metric.name, metric.value]));
  };
  await page.addInitScript(() => {
    const times: number[] = [];
    const sizes: number[][] = [];
    const gl = WebGL2RenderingContext.prototype;
    const draw = gl.drawElements;
    gl.drawElements = function (...args) {
      draw.apply(this, args);
      if (!(this.canvas instanceof HTMLCanvasElement) || this.canvas.id !== "folded-stripes") return;
      const previous = sizes.at(-1);
      if (previous?.[0] !== this.drawingBufferWidth || previous[1] !== this.drawingBufferHeight)
        sizes.push([this.drawingBufferWidth, this.drawingBufferHeight]);
      times.push(performance.now());
      if (times.length > 60 && times.length <= 120) window.scrollBy(0, 3);
      if (times.length === 121) {
        this.canvas.dataset.draws = JSON.stringify({times, sizes});
        gl.drawElements = draw;
      }
    };
  });
  await page.setViewportSize({width: 768, height: 720});
  await page.goto("/");
  const artwork = page.locator("#folded-stripes");
  await expect(artwork).toBeVisible();
  const start = await resources();
  await expect(artwork).toHaveAttribute("data-draws", /times/, {timeout: 45000});
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
  const {times, sizes}: {times: number[]; sizes: number[][]} = JSON.parse((await artwork.getAttribute("data-draws"))!);
  function measure(first: number) {
    const samples = times.slice(first + 1, first + 61).map((t, i) => t - times[first + i]!).sort((a,b) => a - b);
    expect(samples).toHaveLength(60);
    expect(samples[29]).toBeGreaterThan(0);
    return { median: samples[29], p95: samples[56], samples };
  }
  const metrics = {
    rendering: "SwiftShader, draw submission times in ms", viewport: page.viewportSize(),
    browser: page.context().browser()?.version(), platform: process.platform,
    firstDraw: times[0], sizes, sustained: measure(0), scrolling: measure(60),
    resources: { start, end: await resources() },
  };
  await info.attach("software-draw-times", {body: JSON.stringify(metrics), contentType: "application/json"});
});

test("RENDER-003: persistent slow frames reduce the drawing buffer without shrinking the print", async ({ page }) => {
  await page.setViewportSize({width: 768, height: 720});
  await page.addInitScript(() => {
    const request = window.requestAnimationFrame.bind(window);
    const start = performance.now();
    window.requestAnimationFrame = callback => request(now => callback(now + 4 * (now - start)));
  });
  await page.goto("/");
  const canvas = page.locator("#folded-stripes");
  await expect(canvas).toBeVisible();
  await expect.poll(() => canvas.evaluate((el: HTMLCanvasElement) => el.width / el.clientWidth),
    {timeout: 20000}).toBeCloseTo(.64, 2);
  expect(await canvas.evaluate(el => el.clientWidth)).toBeGreaterThan(700);
});
