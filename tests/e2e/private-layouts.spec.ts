import { expect, test, type Locator, type Page } from "@playwright/test";
import { defaultContact } from "../../src/lib/cms/contact";
import type { PortfolioDocument } from "../../src/lib/cms/content";

const backend = process.env.ANYA_PREVIEW_TEST_BACKEND ?? "http://127.0.0.1:54329";
const postId = "00000000-0000-4000-8000-000000000666";
const filmId = "814e4e41-a3f1-48c9-b71f-e0a83cb81f68";
const privateUrl = "https://outbound.example.test/unsaved-destination";

test.use({ launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } });

async function signIn(page: Page, email = "anya@example.test") {
  await page.goto("/admin");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

function layout(locator: Locator) {
  return locator.evaluate(element => {
    const { width, x } = element.getBoundingClientRect();
    const { color, fontFamily, fontSize, lineHeight } = getComputedStyle(element);
    return { width, x, color, fontFamily, fontSize, lineHeight, viewport: element.ownerDocument.defaultView?.innerWidth };
  });
}

test.beforeEach(async ({ context, request }) => {
  await request.post(`${backend}/__reset`);
  await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
});

test("CMS-016: preview the unsaved homepage with the public responsive layout and fixed artwork", async ({ page, context, request }) => {
  const { document: published } = await (await request.post(`${backend}/__state`, {
    data: { selections: ["broadcast", "screen-test"], hasResume: true },
  })).json() as { document: PortfolioDocument };
  const draft: PortfolioDocument = {
    ...published,
    segments: [{ text: "The unsaved biography. " }, { text: "Draft link", linkId: "draft-link" }],
    links: [{ id: "draft-link", href: privateUrl, title: "Draft link", summary: "", image: null, imageAlt: "" }],
    caseStudies: [
      { slug: "not-published", label: "" },
      { slug: "screen-test", label: "Draft placement label" },
      { slug: "broadcast", label: "" },
    ],
    contact: { ...defaultContact, message: "Unsaved Contact: reach me by email or see LinkedIn and my résumé." },
  };
  await page.emulateMedia({ reducedMotion: "reduce" });
  await signIn(page);
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toHaveCount(0);
  // Exercise the public module contract independently of the homepage controls.
  await page.evaluate(async ({ draft, modulePath }) => {
    const container = document.createElement("section");
    container.id = "homepage-preview-test";
    document.body.append(container);
    const { showHomePreview } = await import(modulePath);
    await showHomePreview(container, draft);
  }, { draft, modulePath: "/src/scripts/home-preview.ts" });
  const frame = page.frameLocator("#homepage-preview-test iframe");
  await expect(frame.locator(".biography")).toHaveText("The unsaved biography. Draft link");
  await expect(frame.locator(".biography a")).toHaveAttribute("aria-disabled", "true");
  await expect(frame.locator(".biography a")).not.toHaveAttribute("href");
  await expect(frame.locator("#contact a")).toHaveText(["email", "LinkedIn", "résumé"]);
  await expect(frame.locator("#selected-works article h3")).toHaveText(["Screen test", "Campus broadcast"]);
  await expect(frame.locator("#study-2 .credit")).toHaveText("Draft placement label");

  const publicPage = await context.newPage();
  await publicPage.emulateMedia({ reducedMotion: "reduce" });
  await publicPage.goto("/");
  await expect(publicPage.locator(".biography")).not.toContainText("unsaved biography");
  await expect(publicPage.locator("#contact")).not.toContainText("Unsaved Contact");
  const print = frame.locator(".print");
  const poster = print.locator(".artwork > div");
  await expect(poster).toHaveCSS("background-image", /marbled-disc/);
  const seed = await frame.locator("body").evaluate(async (_, path) => {
    const { foldSeed } = await import(path);
    return foldSeed();
  }, "/src/scripts/artwork-seed.ts");
  for (const width of [1440, 390]) {
    await publicPage.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    await page.locator("#homepage-preview-test").evaluate((element, width) => {
      element.setAttribute("data-preview-size", width === 1440 ? "desktop" : "mobile");
    }, width);
    await expect.poll(() => layout(print)).toEqual(await layout(publicPage.locator(".print")));
    await expect(frame.locator(".biography")).toHaveCSS("font-family", '"Source Serif 4 Variable", serif');
    expect(await frame.locator("body").evaluate(async (_, path) => {
      const { foldSeed } = await import(path);
      return foldSeed();
    }, "/src/scripts/artwork-seed.ts")).toEqual(seed);
  }
  const previewUrl = await frame.locator("body").evaluate(() => location.href);
  expect(previewUrl).toBe("about:srcdoc");
  expect(await frame.locator("body").evaluate(() => history.state)).toBeNull();
  const canvas = frame.locator("#folded-stripes");
  await print.scrollIntoViewIfNeeded();
  await expect(canvas).toBeVisible();
  await canvas.evaluate((element: HTMLCanvasElement) => {
    const context = element.getContext("webgl2")?.getExtension("WEBGL_lose_context");
    if (!context) throw new Error("Expected the private preview's WebGL renderer.");
    context.loseContext();
  });
  await expect(canvas).toBeHidden();
  await expect(poster).toBeVisible();
});

test("CMS-026: unsaved project shares type, media order and crop across real viewports", async ({ page, context, request }) => {
  const blocks = [
    { type: "video", videoId: filmId, caption: "Synthetic documentary credit", playbackUrl: `${backend}/film.m3u8` },
    { type: "heading", text: "Campus broadcast", links: [{ start: 0, end: 6, href: privateUrl }] },
    { type: "paragraph", text: "A private note before publication." },
  ];
  await request.post(`${backend}/__state`, { data: { openingBlocks: [blocks[0], { type: "paragraph", text: "The live note." }] } });
  await page.route(`**/api/admin/publishing/posts/${postId}`, route => route.fulfill({ json: {
    id: postId, title: "Campus broadcast", categoryId: "film", slug: "broadcast", revision: 2, status: "published", blocks,
  } }));
  await page.route("**/api/admin/publishing/categories", route => route.fulfill({ json: {
    categories: [{ id: "film", name: "TVM Productions" }],
  } }));
  await page.route(`**/api/admin/publishing/videos/${filmId}`, route => route.fulfill({ json: { id: filmId, status: "ready" } }));
  await page.route(`**/api/admin/publishing/videos/${filmId}/preview`, route => route.fulfill({ json: { playbackUrl: `${backend}/film.m3u8?private=1` } }));
  await signIn(page);
  await page.goto(`/admin/posts/${postId}`);
  await page.locator("#project-role").evaluate(element => element.closest("details")?.setAttribute("open", ""));
  await page.getByLabel("Anya’s role", { exact: true }).fill("Unsaved role");
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = page.frameLocator("#post-preview iframe");
  await expect(preview.getByRole("heading", { level: 1 })).toHaveText("Campus broadcast");
  await expect(preview.locator("article > figure:first-child figcaption")).toHaveText("Synthetic documentary credit");
  await expect(preview.locator(".project-title")).toContainText("Unsaved role");
  await expect(preview.locator("article > p")).toHaveText("A private note before publication.");
  await expect(preview.getByRole("link", { name: "Campus", exact: true })).toHaveAttribute("aria-disabled", "true");
  await expect(preview.getByRole("link", { name: "Campus", exact: true })).not.toHaveAttribute("href");
  await expect(preview.locator("video")).toHaveAttribute("data-crop-until", String(214 + 5 / 24));
  await expect(preview.locator(".video-player")).toHaveAttribute("data-cinematic", "true");
  await expect(page.locator("#post-preview iframe")).not.toHaveAttribute("srcdoc", /outbound\.example|private=1/);

  const live = await context.newPage();
  await live.goto("/work/broadcast");
  await expect(live.locator("article > p")).toHaveText("The live note.");
  await expect(live.locator(".project-title")).not.toContainText("Unsaved role");
  for (const width of [1440, 390]) {
    await live.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    if (width === 390) await page.getByRole("button", { name: "Mobile", exact: true }).click();
    for (const selector of ["article", ".project-title h1", "article > p"]) {
      await expect.poll(() => layout(preview.locator(selector))).toEqual(await layout(live.locator(selector)));
    }
    await expect(preview.locator(".cropped video")).toHaveCSS("object-fit", "cover");
  }
  await page.setViewportSize({ width: 320, height: 800 });
  await expect.poll(async () => (await layout(preview.locator("article"))).viewport).toBe(320);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test("CMS-016/026: every render requires an editor, same origin and POST", async ({ page, request, baseURL }) => {
  const origin = new URL(baseURL!).origin;
  const paths = ["/api/admin/preview/homepage", "/api/admin/preview/project"];
  for (const path of paths) {
    const denied = await request.post(path, { headers: { Origin: origin }, data: { title: "Do not echo this" } });
    expect(denied.status()).toBe(401);
    expect(denied.headers()["cache-control"]).toBe("private, no-store");
    expect(denied.headers()["x-frame-options"]).toBe("DENY");
    expect(await denied.text()).not.toContain("Do not echo this");
  }
  await signIn(page, "other@example.test");
  await expect(page.getByRole("alert")).toContainText("could not access");
  for (const path of paths) {
    expect((await page.request.post(path, { headers: { Origin: origin }, data: {} })).status()).toBe(401);
  }
  await signIn(page);
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toHaveCount(0);
  for (const path of paths) {
    expect((await page.request.get(`${path}?draft=invalid`)).status()).toBe(405);
    expect((await page.request.post(path, { headers: { Origin: "https://outbound.example.test" }, data: {} })).status()).toBe(403);
  }
  await page.context().clearCookies();
  for (const path of paths) {
    expect((await page.request.post(path, { headers: { Origin: origin }, data: {} })).status()).toBe(401);
  }
});
