import { chromium, expect, type Page, type TestInfo } from "@playwright/test";
import sharp from "sharp";
import { cpus, release, totalmem } from "node:os";
import { biography, localOnly, saveEvidence, test, usePoster, waitForRender } from "./fixtures";
import { origin, visualChromiumArgs } from "./ports";

const screenshotOptions = {
  animations: "disabled",
  caret: "hide",
  scale: "css",
} satisfies Parameters<Page["screenshot"]>[0];
const rawPixels = (buffer: Buffer) => sharp(buffer).removeAlpha().raw().toBuffer();

async function record(info: TestInfo, name: string, data: unknown) {
  await saveEvidence(info, `${name}.json`, JSON.stringify(data, null, 2), "application/json");
}

const linearRgb = Array.from({ length: 256 }, (_, channel) => {
  const srgb = channel / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
});
const luminance = (pixels: Buffer, channel: number) =>
  0.2126 * linearRgb[pixels[channel]] + 0.7152 * linearRgb[pixels[channel + 1]] + 0.0722 * linearRgb[pixels[channel + 2]];

async function measureArtworkContrast({ page, info, name, sample }: {
  page: Page; info: TestInfo; name: string; sample: "biography" | "navigation";
}) {
  await waitForRender(page);
  const actual = await page.screenshot(screenshotOptions);
  await saveEvidence(info, `${name}-actual.png`, actual, "image/png");
  const ink = sample === "biography" ? ".biography, .biography a" : "header .nav-action";
  const maskStyle = (color: string) => `${ink} {
      -webkit-text-fill-color: ${color} !important;
      text-decoration: none !important;
      background: none !important;
    }`;
  const samples = [];
  for (const [label, color] of [["white", "white"], ["black", "black"], ["background", "transparent"]]) {
    const buffer = await page.screenshot({ ...screenshotOptions, style: maskStyle(color) });
    await saveEvidence(info, `${name}-${label}.png`, buffer, "image/png");
    samples.push(await rawPixels(buffer));
  }
  const [white, black, background] = samples;
  const text = await rawPixels(actual);
  let worst = Infinity, count = 0, below3 = 0, below45 = 0;
  for (let i = 0; i < text.length; i += 3) {
    // Measure almost fully painted glyph pixels, independently of edge
    // antialiasing. The background is the same frame with its glyphs hidden.
    if ([0, 1, 2].some(channel => white[i + channel] - black[i + channel] < 245)) continue;
    const foreground = luminance(text, i);
    const behind = luminance(background, i);
    const ratio = (Math.max(foreground, behind) + 0.05) / (Math.min(foreground, behind) + 0.05);
    worst = Math.min(worst, ratio);
    count++;
    if (ratio < 3) below3++;
    if (ratio < 4.5) below45++;
  }
  expect(count, "the glyph mask must sample actual artwork text").toBeGreaterThan(100);
  await record(info, `${name}-ART-007`, {
    sample, solidGlyphPixels: count, worstRatio: worst,
    glyphPixelsBelow3: below3, glyphPixelsBelow4_5: below45,
  });
}

test("ART-007 separately records poster biography, opening navigation and WebGL biography contrast", async ({ page, context }, info) => {
  await usePoster(page);
  for (const width of [390, 768, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(page.locator("#folded-stripes")).toBeHidden();
    await expect(biography(page)).toBeVisible();
    await measureArtworkContrast({ page, info, name: `poster-${width}`, sample: "biography" });
  }
  await page.emulateMedia({ reducedMotion: "no-preference" });
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(page.locator("body")).toHaveAttribute("data-opening", "");
    await expect(page.locator("#folded-stripes")).toBeHidden();
    await measureArtworkContrast({ page, info, name: `opening-navigation-${width}`, sample: "navigation" });
  }

  const software = await context.newPage();
  try {
    await software.setViewportSize({ width: 1440, height: 900 });
    await software.addInitScript(() => {
      const value = Number(new URL(location.href).searchParams.get("contrast-seed"));
      Math.random = () => value;
    });
    for (const seed of [0.17, 0.51, 0.84]) {
      await software.goto(`/?contrast-seed=${seed}`);
      await expect(software.locator("#folded-stripes"), "software WebGL must render the diagnostic sample").toBeVisible();
      await measureArtworkContrast({ page: software, info, name: `swiftshader-${seed}`, sample: "biography" });
    }
  } finally {
    await software.close();
  }
});

test("RENDER-004: repeat the poster using the same renderer as visual comparison", async ({ baseURL }, info) => {
  const browser = await chromium.launch({ args: visualChromiumArgs });
  try {
    const context = await browser.newContext({ baseURL, viewport: { width: 768, height: 844 },
      reducedMotion: "reduce", deviceScaleFactor: 1, locale: "en-US", timezoneId: "UTC", colorScheme: "light",
    });
    await localOnly(context);
    const page = await context.newPage();
    await usePoster(page);
    await page.goto("/");
    await expect(page.locator("#folded-stripes")).toBeHidden();
    await waitForRender(page);
    const cold = await page.screenshot(screenshotOptions);
    await saveEvidence(info, "poster-cold.png", cold, "image/png");
    const pixels = [await rawPixels(cold)];
    for (let sample = 0; sample < 3; sample++) {
      await page.goto("/");
      await waitForRender(page);
      await page.screenshot(screenshotOptions);
      const buffer = await page.screenshot(screenshotOptions);
      pixels.push(await rawPixels(buffer));
      await saveEvidence(info, `poster-repeat-${sample + 1}.png`, buffer, "image/png");
    }
    const [first, ...repeats] = pixels;
    let biggestChannelDifference = 0;
    for (const sample of repeats) {
      for (let i = 0; i < first.length; i++) {
        biggestChannelDifference = Math.max(biggestChannelDifference, Math.abs(first[i] - sample[i]));
      }
    }
    await record(info, "poster-repeat", {
      width: 768, height: 844, samples: pixels.length, biggestChannelDifference, rendererArgs: visualChromiumArgs,
    });
    expect(biggestChannelDifference, "poster pixel variance across separate navigations").toBe(0);
  } finally {
    await browser.close();
  }
});

test("RENDER-004: live scroll frames move the reflection", async ({ context }, info) => {
  const motion = await context.newPage();
  try {
    await motion.setViewportSize({ width: 768, height: 844 });
    await motion.emulateMedia({ reducedMotion: "no-preference" });
    await motion.addInitScript(() => { Math.random = () => 0.51; });
    await motion.goto("/");
    await expect(motion.locator("#folded-stripes")).toBeVisible();
    await waitForRender(motion);
    const frames = [];
    for (const offset of [-80, 0, 80]) {
      await motion.evaluate(distance => {
        const text = document.querySelector(".biography");
        const bar = document.querySelector("header");
        if (!text || !bar) throw new Error("Missing introduction or header");
        window.scrollBy(0, text.getBoundingClientRect().bottom - bar.getBoundingClientRect().bottom + distance);
      }, offset);
      await waitForRender(motion);
      const sweep = await motion.locator(".artwork").evaluate(art => Number(getComputedStyle(art).getPropertyValue("--name-sweep")));
      frames.push({ offset, sweep });
      await saveEvidence(info, `live-scroll-${offset}.png`, await motion.screenshot(screenshotOptions), "image/png");
    }
    await record(info, "live-scroll", { renderer: "Chromium software WebGL (SwiftShader)", frames });
    expect(frames[1].sweep).toBeGreaterThan(frames[0].sweep);
    expect(frames[2].sweep).toBeGreaterThan(frames[1].sweep);
  } finally {
    await motion.close();
  }
});

test("laboratory navigation timings on local synthetic content", async ({ browser }, info) => {
  const samples = [];
  for (let run = 1; run <= 5; run++) {
    for (const { route, selector } of [
      { route: "/", selector: ".biography" },
      { route: "/work/screen-test", selector: "article h1" },
      { route: "/admin", selector: "form input[type=email]" },
    ]) {
      const context = await browser.newContext({ baseURL: origin, viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
      try {
        await localOnly(context);
        const page = await context.newPage();
        await usePoster(page);
        await page.addInitScript(() => {
          const entries: PerformanceEntry[] = [];
          const observers = ["largest-contentful-paint", "layout-shift"].map(type => {
            const observer = new PerformanceObserver(list => entries.push(...list.getEntries()));
            observer.observe({ type, buffered: true });
            return observer;
          });
          Object.defineProperty(window, "readLabEntries", { value: () => {
            for (const observer of observers) entries.push(...observer.takeRecords());
            return entries;
          } });
        });
        const failed: string[] = [];
        page.on("requestfailed", request => {
          if (new URL(request.url()).origin === origin) failed.push(`${request.method()} ${new URL(request.url()).pathname}`);
        });
        page.on("response", response => {
          if (new URL(response.url()).origin === origin && response.status() >= 400) {
            failed.push(`${response.status()} ${new URL(response.url()).pathname}`);
          }
        });
        const response = await page.goto(route);
        expect(response?.status(), route).toBe(200);
        await expect(page.locator(selector)).toBeVisible();
        await waitForRender(page);
        await expect.poll(() => page.evaluate(() => performance.getEntriesByName("first-contentful-paint").length))
          .toBeGreaterThan(0);
        const metrics = await page.evaluate(() => {
          const navigation = performance.getEntriesByType("navigation")[0];
          if (!(navigation instanceof PerformanceNavigationTiming)) throw new Error("Navigation timing is unavailable");
          const paint = performance.getEntriesByName("first-contentful-paint")[0];
          if (!("readLabEntries" in window) || typeof window.readLabEntries !== "function") throw new Error("Lab observer is unavailable");
          const entries: PerformanceEntry[] = window.readLabEntries();
          const lcp = entries.filter(entry => entry.entryType === "largest-contentful-paint").at(-1);
          let maxShift = 0, windowStart = -Infinity, previousShift = -Infinity, windowScore = 0;
          for (const entry of entries) {
            if (entry.entryType !== "layout-shift" || !("value" in entry) || typeof entry.value !== "number"
              || !("hadRecentInput" in entry) || entry.hadRecentInput) continue;
            if (entry.startTime - previousShift >= 1000 || entry.startTime - windowStart >= 5000) {
              windowStart = entry.startTime;
              windowScore = 0;
            }
            previousShift = entry.startTime;
            windowScore += entry.value;
            maxShift = Math.max(maxShift, windowScore);
          }
          return {
            ttfbMs: navigation.responseStart - navigation.requestStart,
            domContentLoadedMs: navigation.domContentLoadedEventEnd,
            loadMs: navigation.loadEventEnd,
            firstContentfulPaintMs: paint?.startTime ?? null,
            lastObservedLcpMs: lcp?.startTime ?? null,
            observedCls: maxShift,
            transferBytes: performance.getEntriesByType("resource")
              .reduce((bytes, entry) => bytes + (entry instanceof PerformanceResourceTiming ? entry.transferSize : 0), navigation.transferSize),
          };
        });
        expect(metrics.loadMs, route).toBeGreaterThan(0);
        expect(metrics.transferBytes, route).toBeGreaterThan(0);
        samples.push({ run, route, ...metrics, failed });
      } finally {
        await context.close();
      }
    }
  }
  await record(info, "lab-timings", {
    method: "Local Astro development server, loopback, fixed Chromium viewport and static poster. Fresh browser contexts; observations stop after fonts, visible images and two animation frames. No throttling or field-data claim.",
    environment: {
      platform: process.platform, architecture: process.arch, release: release(), cpu: cpus()[0]?.model,
      memoryBytes: totalmem(), chromium: browser.version(), node: process.version,
    },
    samples,
  });
});
