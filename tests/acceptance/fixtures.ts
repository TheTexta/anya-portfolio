import { expect, test as base, type APIRequestContext, type BrowserContext, type Page, type TestInfo } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { backend, origin } from "./ports";

export const viewports = [320, 375, 390, 430, 639, 640, 641, 768, 1023, 1024, 1025, 1280, 1440, 1920, 2560];
export const longTitle = "Audience stories from the first rehearsal through the final curtain and everything in between";
export const projectId = "00000000-0000-4000-8000-000000000432";
export const projectTitle = "Production diary";
export const projectEditor = `/admin/posts/${projectId}`;

export const test = base.extend<{ loopback: void }>({
  loopback: [async ({ context, request }, use) => {
    expect((await request.post(`${backend}/__reset`)).ok(), "reset the acceptance backend").toBe(true);
    await localOnly(context);
    await use();
  }, { auto: true }],
});

export async function localOnly(context: BrowserContext) {
  await context.route("**/*", route => [origin, backend].includes(new URL(route.request().url()).origin)
    ? route.continue()
    : route.abort());
}

export async function seed(request: APIRequestContext, data: Record<string, unknown>) {
  expect((await request.post(`${backend}/__state`, { data })).ok(), "seed the acceptance backend").toBe(true);
}

export async function saveEvidence(info: TestInfo, name: string, body: string | Buffer, contentType: string) {
  await mkdir(info.outputDir, { recursive: true });
  const path = info.outputPath(name);
  await writeFile(path, body);
  await info.attach(name, { path, contentType });
}

export const biography = (page: Page) => page.locator(".biography");
export const editor = (page: Page) => page.locator("#paragraph-input [contenteditable=true]");
export const workspace = (page: Page) => page.getByRole("navigation", { name: "Workspace" });
export const projectsToggle = (page: Page) => page.locator("header summary:visible");
export const projectMenu = (page: Page) => page.locator("#project-list:visible, #mobile-projects:visible");

export function tabThroughLinks(page: Page) {
  // Safari's default on macOS uses Option-Tab to reach links.
  const webkitOnMac = process.platform === "darwin" && page.context().browser()?.browserType().name() === "webkit";
  return page.keyboard.press(webkitOnMac ? "Alt+Tab" : "Tab");
}

export async function signIn(page: Page, email = "anya@example.test") {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

export async function openHomepageEditor(page: Page) {
  expect((await page.goto("/admin"))?.status()).toBe(200);
  await signIn(page);
  await expect(workspace(page).getByRole("link", { name: "Homepage", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(editor(page)).toBeVisible();
}

export async function usePoster(page: Page) {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = new Proxy(HTMLCanvasElement.prototype.getContext, {
      apply(original, canvas, args) {
        return canvas.id === "folded-stripes" && args[0] === "webgl2" ? null : Reflect.apply(original, canvas, args);
      },
    });
  });
}

export async function waitForRender(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images]
      .filter(image => image.loading !== "lazy" || image.getBoundingClientRect().top < innerHeight)
      .map(image => image.decode().catch(() => {})));
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  });
}

export async function expectNoHorizontalOverflow(page: Page) {
  const dimensions = await page.evaluate(() => ({
    viewport: innerWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  expect(dimensions.document, page.url()).toBeLessThanOrEqual(dimensions.viewport);
  expect(dimensions.body, page.url()).toBeLessThanOrEqual(dimensions.viewport);
}

// The regular loopback backend does not implement project drafts or upload
// metadata. Only these read routes receive synthetic UI data; sign-in, page
// access, homepage writes and public reads still use the real Astro endpoints.
export async function fillWorkspaceLists(page: Page) {
  const category = { id: "00000000-0000-4000-8000-000000000101", name: "Film projects" };
  const summary = {
    id: projectId, title: projectTitle, slug: "production-diary", categoryId: category.id,
    revision: 2, status: "draft", publishedRevision: null,
  };
  const draft = {
    ...summary,
    blocks: [{ type: "paragraph", text: "Opening notes from a fictional rehearsal." }, { type: "heading", text: "Credits" }],
  };
  const endpoints = [
    { path: "/categories", data: { categories: [category], revision: 0 } },
    { path: "/posts", data: { posts: [summary], mediaCleanupPending: false } },
    { path: `/posts/${projectId}`, data: draft },
    { path: "/uploads", data: { items: [], more: false } },
  ];
  for (const { path, data } of endpoints) {
    await page.route(url => url.pathname === `/api/admin/publishing${path}`, route => route.request().method() === "GET"
      ? route.fulfill({ json: data })
      : route.fallback());
  }
}
