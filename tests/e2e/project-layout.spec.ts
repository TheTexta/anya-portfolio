import { expect, test } from "@playwright/test";
import sharp from "sharp";

const backend = "http://127.0.0.1:54329";
const projectDetails = { role: "Editor", organisation: "TVM", year: "2026", homepageExcerpt: "A short edit. A second sentence." };
const assetId = "00000000-0000-4000-8000-000000000771";
const photo = { type: "image", assetId, alt: "Studio lights", caption: "Behind the scenes" };
const paragraph = { type: "paragraph", text: "Here are the opening notes. Another sentence. ".repeat(12) };

test.beforeEach(async ({ request, page }) => {
  await request.post(`${backend}/__reset`);
  await page.emulateMedia({ reducedMotion: "reduce" });
});

test("PROJECT-014–018: one visible title, shared measure, type and vertical rhythm across the grid", async ({page, request}) => {
  await request.post(`${backend}/__state`, {data: { projectDetails }});
  await page.goto("/work/broadcast");
  const title = page.getByRole("heading", {level: 1});
  await expect(title).toBeVisible();
  await expect(title).toHaveText("Campus broadcast");
  await expect(page.locator("article > figure:first-child + .project-title p")).toHaveText(["TVM Productions", "Editor · TVM · 2026"]);
  await expect(page.locator("article")).not.toContainText(projectDetails.homepageExcerpt);
  await page.evaluate(() => document.fonts.ready);
  const prose = page.locator("article > p");
  await expect(prose).toHaveCSS("font-family", '"Source Serif 4 Variable", serif');
  await expect(prose).toHaveCSS("font-size", "18px");
  await expect(prose).toHaveCSS("line-height", "29.25px");
  await expect(prose).toHaveCSS("color", "rgb(0, 0, 0)");
  expect(await page.evaluate(() => [...document.fonts].some(font =>
    font.family.includes("Source Serif 4") && font.status === "loaded"))).toBe(true);
  for (const width of [320, 390, 639, 640, 641, 768, 1023, 1024, 1025, 1440, 1920]) {
    await page.setViewportSize({width, height: 900});
    const [bar, film, heading, metadata, sub, copy] = await page.evaluate(() =>
      ["header", "article > figure", "article h1", ".project-title", "article h2", "article > p"].map(selector =>
        document.querySelector(selector)!.getBoundingClientRect()));
    const expected = width < 640 ? width - 32 : width < 1024 ? width - 64 : Math.min(1056, (width - 16) * 5 / 6 - 16);
    for (const box of [film!, heading!, sub!, copy!]) {
      expect(box.width).toBeCloseTo(expected, 1);
      expect(box.left).toBeCloseTo((width - expected) / 2, 1);
    }
    expect(film!.top - bar!.bottom).toBe(width < 640 ? 32 : width < 1024 ? 48 : 64);
    expect(heading!.top - film!.bottom).toBe(width < 640 ? 24 : 32);
    expect(sub!.top - metadata!.bottom).toBe(width < 640 ? 24 : 32);
    expect(copy!.top - sub!.bottom).toBe(16);
    await expect(title).toHaveCSS("font-size", width < 1024 ? "32px" : "44px");
    await expect(page.locator("article h2")).toHaveCSS("font-size", width < 1024 ? "22px" : "24px");
  }
  const end = page.getByRole("link", {name: "All projects", exact:true});
  await expect(end.locator("span")).toHaveCSS("text-decoration-line", "none");
  await expect(end).toHaveCSS("min-height", "44px");
  await expect(page.locator("footer")).toHaveCount(0);
  await end.focus();
  await expect(page.getByRole("banner")).toBeInViewport({ratio:1});
  await end.press("Enter");
  await expect(page).toHaveURL(/\/#all-projects$/);
  await expect(page.locator("#all-projects")).toBeInViewport();
  await expect(page.locator("#all-projects")).toBeFocused();
});

test("MEDIA-019/022/023: portrait fits, captions follow the picture, decorative images keep empty alt", async ({page, request}) => {
  const openingBlocks = [photo, {type:"heading", text:"Campus broadcast"}, paragraph, paragraph,
    {type:"heading", text:"Credits"}, paragraph, {...photo, decorative:true, alt:""}];
  await request.post(`${backend}/__state`, {data:{openingBlocks}});
  const image = await sharp({create:{width:600, height:1200, channels:3, background:"#b012c2"}}).png().toBuffer();
  await page.route(`**/images/${assetId}`, route => route.fulfill({contentType:"image/png", body:image}));
  await page.goto("/work/broadcast");
  await expect(page.getByText("Campus broadcast", {exact:true}).filter({visible:true})).toHaveCount(1);
  await expect(page.locator("article > figure:first-child > img")).toHaveAttribute("alt", photo.alt);
  await expect(page.locator("article img").last()).toHaveAttribute("alt", "");
  await expect(page.locator("article figure > figcaption").first()).toHaveText(photo.caption);
  await page.locator("article img").first().evaluate((img:HTMLImageElement) => img.decode());
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({width, height:800});
    const figure = page.locator("article figure").first();
    const img = (await figure.locator("img").boundingBox())!;
    const caption = (await figure.locator("figcaption").boundingBox())!;
    expect(img.height).toBe(680);
    expect(img.width).toBe(340);
    expect(img.x + img.width / 2).toBeCloseTo(width / 2);
    expect(caption.x).toBe(img.x);
    expect(caption.y - img.y - img.height).toBe(8);
    const gaps = await page.locator("article").evaluate(el => {
      const boxes = [...el.children].map(child => child.getBoundingClientRect());
      return boxes.slice(1).map((box,i) => box.top - boxes[i]!.bottom);
    });
    const gap = width >= 640 ? 32 : 24;
    expect(gaps.slice(0,6)).toEqual([gap, gap, 24, width >= 640 ? 48 : 32, 16, width >= 1024 ? 48 : 32]);
    // Compare the rendered pixels to a solid, square-cornered portrait with white gutters.
    const {data, info} = await sharp(await figure.screenshot()).removeAlpha().raw().toBuffer({resolveWithObject:true});
    const left = (info.width - 340) / 2;
    for (const y of [0, 340, 679]) {
      const row = data.subarray(y * info.width * 3, (y + 1) * info.width * 3);
      expect(row.equals(Buffer.concat([Buffer.alloc(left * 3, 255), Buffer.alloc(340 * 3, "b012c2", "hex"), Buffer.alloc(left * 3, 255)]))).toBe(true);
    }
  }
});

test("ACCESS-018: image space matches the decoded portrait even while the request is delayed", async ({page, request}) => {
  const dimensions = { width: 512, height: 1024 };
  await request.post(`${backend}/__state`, {data:{openingBlocks:[{...photo, dimensions}, paragraph]}});
  const image = await sharp({create:{...dimensions, channels:3, background:"#b012c2"}}).webp().toBuffer();
  const { promise, resolve } = Promise.withResolvers<void>();
  await page.route(`**/images/${assetId}`, async route => {
    await promise;
    await route.fulfill({contentType:"image/webp", body:image});
  });
  try {
    await page.setViewportSize({width:1440, height:800});
    await page.goto("/work/broadcast", {waitUntil:"domcontentloaded"});
    const img = page.locator("article img");
    const caption = page.locator("article figcaption");
    await expect(img).toHaveAttribute("width", "512");
    await expect(img).toHaveAttribute("height", "1024");
    await expect(img).toHaveJSProperty("naturalWidth", 0);
    expect(await img.boundingBox()).toMatchObject({width:340, height:680});
    await page.setViewportSize({width:320, height:800});
    await expect.poll(() => img.boundingBox()).toMatchObject({width:288, height:576});
    const reserved = await img.boundingBox();
    const reservedCaption = await caption.boundingBox();
    resolve();
    await img.evaluate((element: HTMLImageElement) => element.decode());
    expect(await img.boundingBox()).toEqual(reserved);
    expect(await caption.boundingBox()).toEqual(reservedCaption);
  } finally { resolve(); }
});

test("ACCESS-018: an old image reserves bounded space without claiming an intrinsic size", async ({page, request}) => {
  await request.post(`${backend}/__state`, {data:{openingBlocks:[photo, paragraph]}});
  const { promise, resolve } = Promise.withResolvers<void>();
  await page.route(`**/images/${assetId}`, async route => {
    await promise;
    await route.fulfill({contentType:"image/svg+xml",
      body:'<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"/>'});
  });
  try {
    await page.setViewportSize({width:320, height:800});
    await page.goto("/work/broadcast", {waitUntil:"domcontentloaded"});
    const img = page.locator("article img");
    expect(await img.getAttribute("width")).toBeNull();
    expect(await img.getAttribute("height")).toBeNull();
    await expect(img).toHaveJSProperty("naturalWidth", 0);
    const reserved = (await img.boundingBox())!;
    expect(reserved.width).toBeGreaterThan(0);
    expect(reserved.width).toBeLessThanOrEqual(288);
    expect(reserved.width / reserved.height).toBeCloseTo(4 / 3);
    resolve();
    await img.evaluate((element: HTMLImageElement) => element.decode());
    await expect.poll(() => img.boundingBox()).toMatchObject({width:80, height:40});
  } finally { resolve(); }
});

test("WORK-005–007/013: published excerpt and default label survive a broken poster and still", async ({page, request}) => {
  const openingBlocks = [{type:"video", videoId:"film", posterUrl:`${backend}/broken.png`, playbackUrl:`${backend}/film.m3u8`}, photo, paragraph];
  await request.post(`${backend}/__state`, {data:{projectDetails, openingBlocks, selections:["broadcast"], labels:[""]}});
  await page.route(`**/images/${assetId}`, route => route.fulfill({contentType:"image/svg+xml", body:'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"/>'}));
  await page.goto("/#selected-works");
  const lead = page.locator("#study-1");
  await expect(lead.locator("img")).toHaveAttribute("alt", photo.alt);
  await expect(lead.locator("img")).toHaveJSProperty("naturalWidth", 200);
  await expect(lead.locator(".excerpt")).toHaveText(projectDetails.homepageExcerpt);
  await expect(lead.locator(".credit")).toHaveText("TVM Productions");
  await page.route(`**/images/${assetId}`, route => route.abort());
  await page.reload();
  await expect(lead.locator(".study-media")).toBeHidden();
  await expect(lead.locator(".excerpt")).toBeVisible();
  await lead.getByRole("link").press("Enter");
  await expect(page).toHaveURL(/\/work\/broadcast$/);
});

test("PLAYER-021/022: public film text stays separate from its caption, with a native transcript without scripts", async ({browser, baseURL, request}) => {
  const vtt = "WEBVTT\n\n00:00.000 --> 00:02.000\n[Wind]";
  const film = {type:"video", videoId:"film", playbackUrl:`${backend}/film.m3u8`, caption:"Behind the scenes",
    track:{kind:"captions", language:"en", vtt}, transcript:"Wind\n<script>literal text</script>"};
  await request.post(`${backend}/__state`, {data:{openingBlocks:[film,paragraph]}});
  const page = await browser.newPage({baseURL, javaScriptEnabled:false});
  try {
    await page.goto("/work/broadcast");
    const figure = page.locator("article > figure");
    await expect(figure.locator("track")).toHaveAttribute("kind","captions");
    await expect(figure.locator("track")).toHaveAttribute("srclang","en");
    expect(decodeURIComponent((await figure.locator("track").getAttribute("src"))!.split(",")[1]!)).toBe(vtt);
    await expect(figure.locator("figcaption")).toContainText("Behind the scenes");
    await expect(figure.locator("details p")).toBeHidden();
    await figure.locator("summary").press("Enter");
    await expect(figure.locator("details p")).toHaveText(film.transcript);
    await expect(figure.locator("details script")).toHaveCount(0);
  } finally {
    await page.close();
    await request.post(`${backend}/__reset`);
  }
});

test("PROJECT-014/024/025: text-first project and native return work without scripts", async ({browser, baseURL}) => {
  const page = await browser.newPage({baseURL, javaScriptEnabled:false});
  try {
    await page.goto("/work/screen-test");
    await expect(page.locator("article > :first-child h1")).toHaveText("Screen test");
    await expect(page.locator("article > h2")).toHaveText("Production notes");
    await page.locator('article a[href="/#all-projects"]').click();
    await expect(page.locator("#all-projects")).toBeInViewport();
  } finally { await page.close(); }
});
