import { expect, test, type Page } from "@playwright/test";

const base = "/api/admin/dextery-media/assets";
const origin = "http://127.0.0.1:4322";
const backend = "http://127.0.0.1:54329";
const film = {
  id: "00000000-0000-4000-8000-000000000480", kind: "video", label: "Existing film",
  createdAt: "2026-12-01T00:00:00Z", locations: [], placements: 0, pending: false, blocked: null, videoStatus: "ready",
};
const enabled = (process.env.ANYA_E2E_SHARED_MEDIA ?? "true") === "true";

async function openMedia(page: Page) {
  await page.goto("/admin");
  await page.getByLabel("Email", { exact: true }).fill("anya@example.test");
  await page.getByLabel("Password", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator("#portfolio-editor")).toBeVisible();
  await page.route("**/api/admin/publishing/uploads?*", route => route.fulfill({ json: { items: [film], more: false } }));
  await page.goto("/admin/media");
  await expect(page.getByRole("button", { name: "Inspect Existing film" })).toHaveCount(1);
}

test.beforeEach(async ({ context, request }) => {
  await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
  await request.post(`${backend}/__reset`, { data: {} });
});

test("the media opt-in preserves the existing film list and gates shared API reads", async ({ page, request }) => {
  const anonymous = await request.get(`${base}?kind=image`);
  expect(anonymous.status()).toBe(enabled ? 401 : 404);
  expect(anonymous.headers()["cache-control"]).toBe("private, no-store");
  await openMedia(page);
  await expect(page.getByRole("heading", { name: "Upload to the shared library" })).toHaveCount(enabled ? 1 : 0);
  const authenticated = await page.request.get(`${base}?kind=image`, {
    headers: { Authorization: "Bearer browser-cannot-select-a-project" },
  });
  expect(authenticated.status()).toBe(enabled ? 200 : 404);
  if (enabled) expect(await authenticated.json()).toEqual({ items: [], total: 0 });
});

test("CMS-029: Media search follows catalogue results and identifies saved uses", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await openMedia(page);
  const still = {
    ...film, kind: "image", label: "Still from the first rehearsal", placements: 2, usedInPublishedProject: true,
    locations: [{ title: "First cut", postId: film.id, visibility: "published", revision: 4 }],
    blocked: "This file is in use.",
  };
  const queries: string[] = [];
  await page.route("**/api/admin/publishing/uploads?*", route => {
    const query = new URL(route.request().url()).searchParams;
    queries.push(query.toString());
    const items = query.get("q") === "First cut" ? [still] : [film];
    if (query.get("q") && query.get("offset") === "0") {
      return route.fulfill({ json: { items: [], more: true, nextOffset: 96 } });
    }
    return route.fulfill({ json: { items, more: false } });
  });
  await page.route(`**/api/admin/publishing/uploads/${still.id}?*`, route => route.fulfill({ json: still }));
  await page.getByLabel("Show", { exact: true }).selectOption("image");
  await page.getByLabel("Search Media", { exact: true }).fill("First cut");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.locator("#upload-status")).toContainText("Choose Next to search more uploads");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.locator("#upload-list")).toContainText("2 saved project uses");
  expect(queries).toContain("kind=image&offset=96&q=First+cut");
  const inspect = page.getByRole("button", { name: "Inspect Still from the first rehearsal" });
  await inspect.click();
  const dialog = page.getByRole("dialog", { name: still.label });
  await expect(dialog.getByRole("link", { name: "First cut · Published project · Revision 4", exact: true })).toBeVisible();
  await expect(dialog).toContainText("Showing 1 of 2 saved project uses.");
  await expect(dialog).toContainText("Used on the live site.");
  await expect(dialog.getByRole("button", { name: "Delete file" })).toBeHidden();
  expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(inspect).toBeFocused();
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(page.getByLabel("Search Media", { exact: true })).toBeFocused();
});

test("the shared route rejects cross-origin writes, films, and publication operations", async ({ page }) => {
  test.skip(!enabled, "Shared media is intentionally disabled.");
  await openMedia(page);
  const media = page.request;
  const data = { filename: "film.mp4", contentType: "video/mp4", size: 1234, fingerprint: "synthetic" };
  const headers = { Origin: origin, "Idempotency-Key": "local-test-creation" };
  expect((await media.post(base, { headers: { ...headers, Origin: "https://example.test" }, data })).status()).toBe(403);
  expect((await media.post(base, { headers, data })).status()).toBe(415);
  for (const path of ["", "?kind=video", "?kind=image&kind=video", "?kind=image&project=portfolio"]) {
    expect((await media.get(`${base}${path}`)).status()).toBe(400);
  }
  for (const action of ["parts", "retry", "abort", "complete", "publish", "unpublish"]) {
    expect((await media.post(`${base}/${film.id}/${action}`, { headers, data: {} })).status()).toBe(404);
  }
  expect((await media.get(`${base}/${film.id}/preview`)).status()).toBe(404);
  const state = await (await media.get(`${backend}/__state`)).json();
  expect(state.sharedCreations).toBe(0);
  expect(state.sharedRetries).toBe(0);
});

test("a private shared upload resumes without duplicating the file, retries processing and previews", async ({ page }) => {
  test.skip(!enabled, "Shared media is intentionally disabled.");
  await page.setViewportSize({ width: 320, height: 800 });
  await openMedia(page);
  await page.getByLabel("Show", { exact: true }).selectOption("shared-image");
  await expect(page.locator("#upload-status")).toHaveText("No uploads here yet.");
  let failTransfer = true;
  let puts = 0;
  await page.route("https://shared-files.example.test/upload", async route => {
    expect(route.request().method()).toBe("PUT");
    expect(route.request().postData()).toBe("synthetic-original");
    puts++;
    await route.fulfill({ status: failTransfer ? 503 : 200, headers: { "Access-Control-Allow-Origin": origin } });
  });
  const choose = async (bytes = "synthetic-original") => page.getByLabel("Choose a file").evaluate((node: HTMLInputElement, content) => {
    const files = new DataTransfer();
    files.items.add(new File([content], "Production still.png", { type: "image/png", lastModified: 1 }));
    node.files = files.files;
    node.dispatchEvent(new Event("change", { bubbles: true }));
  }, bytes);
  await choose();
  await page.getByRole("button", { name: "Upload file" }).click();
  await expect(page.locator("#shared-media-status")).toContainText("The upload wasn’t confirmed");
  expect(puts).toBe(3);
  const inspect = page.getByRole("button", { name: "Inspect Production still.png" });
  await inspect.click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Resume upload" }).click();
  await expect(page.getByLabel("Choose a file")).toBeFocused();
  await choose("different-original");
  await page.getByRole("button", { name: "Resume upload" }).click();
  await expect(page.locator("#shared-media-status")).toContainText("Reselect the same original file");
  expect(puts).toBe(3);
  failTransfer = false;
  await choose();
  await page.getByRole("button", { name: "Resume upload" }).click();
  await expect(page.locator("#shared-media-status")).toContainText("Upload received");
  await expect(page.locator("#upload-list")).toContainText("Processing failed.");
  expect(puts).toBe(4);
  await inspect.focus();
  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: "Retry processing" }).click();
  const preview = dialog.locator("img");
  await expect(preview).toBeVisible();
  await expect.poll(() => preview.evaluate(node => node instanceof HTMLImageElement ? node.naturalWidth : 0)).toBeGreaterThan(0);
  await expect(dialog.getByRole("button", { name: "Delete file" })).toBeHidden();
  // Classic scrollbars can reserve space inside the viewport. Check actual
  // horizontal travel and the preview's own scroll area at exactly 320px.
  expect(await dialog.evaluate(node => {
    const root = document.documentElement;
    root.scrollLeft = 320;
    return {
      viewport: window.innerWidth,
      horizontalScroll: root.scrollLeft,
      dialogOverflow: node.scrollWidth - node.clientWidth,
      documentOverflow: Math.max(0, root.scrollWidth - root.clientWidth),
    };
  })).toEqual({ viewport: 320, horizontalScroll: 0, dialogOverflow: 0, documentOverflow: 0 });
  if (process.env.ANYA_SHARED_MEDIA_EVIDENCE) {
    await page.screenshot({ path: `${process.env.ANYA_SHARED_MEDIA_EVIDENCE}/preview-320.png`, style: "astro-dev-toolbar {display:none!important}" });
  }
  await page.keyboard.press("Escape");
  await expect(inspect).toBeFocused();
  await expect(page.locator("#upload-preview img")).toHaveCount(0);
  if (process.env.ANYA_SHARED_MEDIA_EVIDENCE) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.screenshot({ path: `${process.env.ANYA_SHARED_MEDIA_EVIDENCE}/media-1440.png`, style: "astro-dev-toolbar {display:none!important}" });
  }
  const state = await (await page.request.get(`${backend}/__state`)).json();
  expect(state.sharedCreations).toBe(1);
  expect(state.sharedRetries).toBe(1);
});
