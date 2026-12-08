import { test, expect, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";

const id = "00000000-0000-4000-8000-000000000432";
const categories = [{ id: "film", name: "Film projects" }, { id: "social", name: "Social media" }];

async function signIn(page: Page) {
  await page.goto("/admin");
  await page.getByLabel("Email", { exact: true }).fill("anya@example.test");
  await page.getByLabel("Password", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Portfolio editor" })).toBeVisible();
}
async function mockSettings(page: Page) {
  await page.route("**/api/admin/publishing/categories", (route) => route.fulfill({ json: { categories, revision: 3 } }));
  await page.route("**/api/admin/publishing/resume", (route) => route.fulfill({ json: { hasResume: true } }));
}

test.beforeEach(async ({ request }) => { await request.post("http://127.0.0.1:54329/__reset", { data: {} }); });

test("homepage reviews the selected PDF locally and removes categories with revision and replacements", async ({ page }) => {
  await mockSettings(page);
  let uploads = 0;
  let categoryWrite: unknown;
  await page.route("**/api/admin/publishing/resume", (route) => {
    if (route.request().method() === "POST") uploads++;
    return route.fulfill({ json: route.request().method() === "POST" ? { ok: true } : { hasResume: true } });
  });
  await page.route("**/api/admin/publishing/categories", (route) => {
    if (route.request().method() === "PUT") {
      categoryWrite = route.request().postDataJSON();
      return route.fulfill({ json: { categories: [categories[1]], revision: 4 } });
    }
    return route.fulfill({ json: { categories, revision: 3 } });
  });
  await signIn(page);
  await page.getByLabel("Choose a PDF", { exact: true }).setInputFiles({ name: "resume.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\nLocal review fixture") });
  await expect(page.getByRole("link", { name: /Review selected PDF/ })).toHaveAttribute("href", /^blob:/);
  expect(uploads).toBe(0);
  await page.getByRole("button", { name: "Replace résumé", exact: true }).click();
  await expect(page.locator("#resume-status")).toContainText("Résumé published");
  await expect(page.getByRole("link", { name: /Review selected PDF/ })).toBeHidden();
  expect(uploads).toBe(1);
  await page.getByRole("button", { name: "Remove category 1", exact: true }).click();
  await page.getByLabel("Move posts from “Film projects” to", { exact: true }).selectOption("social");
  await page.getByRole("button", { name: "Save categories", exact: true }).click();
  await expect(page.locator("#category-status")).toContainText("Categories saved");
  expect(categoryWrite).toEqual({ categories: [categories[1]], revision: 3, replacements: { film: "social" } });
});

test("native BlockNote retains links and media metadata and stays within phone width", async ({ page }) => {
  await mockSettings(page);
  const draft = {
    id, title: "Production diary", slug: "production-diary", categoryId: "film", revision: 0, status: "draft",
    blocks: [
      { type: "paragraph", text: "Watch TVM.", links: [{ start: 6, end: 9, href: "https://example.test/film" }] },
      { type: "image", assetId: "image-1", alt: "A film still.", caption: "On set.", url: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" },
    ],
  };
  await page.route(`**/api/admin/publishing/posts/${id}`, (route) => {
    if (route.request().method() === "PUT") Object.assign(draft, route.request().postDataJSON(), { revision: draft.revision + 1 });
    return route.fulfill({ json: draft });
  });
  await signIn(page);
  await page.goto(`/admin/posts/${id}`);
  await expect(page.getByRole("textbox", { name: "Post body" })).toContainText("Watch TVM.");
  await page.evaluate(() => {
    const root = document.querySelector("#post-body")!;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode())) {
      const start = node.textContent?.indexOf("TVM") ?? -1;
      if (start < 0) continue;
      const range = document.createRange(); range.setStart(node, start); range.setEnd(node, start + 3);
      window.getSelection()!.removeAllRanges(); window.getSelection()!.addRange(range);
      document.dispatchEvent(new Event("selectionchange")); break;
    }
  });
  await page.getByRole("button", { name: "Add or edit link", exact: true }).click();
  await page.getByLabel("Link destination", { exact: true }).fill("https://example.test/final-film");
  await page.getByRole("button", { name: "Apply link", exact: true }).click();
  await expect(page.locator("#post-body a")).toHaveAttribute("href", "https://example.test/final-film");
  await page.locator("#post-body figure").click();
  await page.getByLabel("Image description", { exact: true }).fill("Anya at the camera.");
  await page.getByLabel("Caption (optional)", { exact: true }).fill("Production day.");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator("#post-status")).toContainText("Draft saved");
  expect(draft.blocks[0]).toEqual({ type: "paragraph", text: "Watch TVM.", links: [{ start: 6, end: 9, href: "https://example.test/final-film" }] });
  expect(draft.blocks[1]).toMatchObject({ type: "image", assetId: "image-1", alt: "Anya at the camera.", caption: "Production day." });
  await mkdir(".impeccable/review", { recursive: true });
  await page.screenshot({ path: ".impeccable/review/post-editor-desktop.png", fullPage: true, style: "astro-dev-toolbar {display:none!important}" });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByRole("button", { name: "Save draft", exact: true })).toBeVisible();
  await page.screenshot({ path: ".impeccable/review/post-editor-mobile.png", fullPage: true, style: "astro-dev-toolbar {display:none!important}" });
});

test("cancelled and removed upload journals do not resurrect video blocks on reopen", async ({ page }) => {
  await mockSettings(page);
  const draft = { id, title: "Draft film", slug: "draft-film", categoryId: "film", revision: 0, status: "draft", blocks: [{ type: "paragraph", text: "Work in progress." }] };
  await page.route(`**/api/admin/publishing/posts/${id}`, (route) => route.fulfill({ json: draft }));
  let aborts = 0;
  await page.route("**/api/admin/publishing/videos/video-removed", (route) => route.fulfill({ json: { id: "video-removed", status: "uploading", partSize: 4 } }));
  await page.route("**/api/admin/publishing/videos/video-removed/abort", (route) => { aborts++; return route.fulfill({ json: { ok: true } }); });
  await signIn(page);
  await page.evaluate((id) => localStorage.setItem(`anya:publishing:videos:${id}`, JSON.stringify([{
    id: "video-removed", postId: id, status: "uploading", progress: 50, detached: true, pendingAttachment: false,
    file: { name: "original.mp4", size: 8, type: "video/mp4", lastModified: 42 }, fingerprint: "sha256:fixture", idempotencyKey: "creation-key",
  }])), id);
  await page.goto(`/admin/posts/${id}`);
  await expect(page.getByRole("textbox", { name: "Post body" })).toContainText("Work in progress.");
  await expect(page.locator('#post-body [data-content-type="video"]')).toHaveCount(0);
  await expect(page.getByText("Removed from this draft.", { exact: false })).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Cancel upload", exact: true }).click();
  await expect.poll(() => aborts).toBe(1);
  await expect(page.locator("#video-jobs")).toBeHidden();
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Post body" })).toBeVisible();
  await expect(page.locator('#post-body [data-content-type="video"]')).toHaveCount(0);
  await expect(page.locator("#video-jobs")).toBeHidden();
});

test("private playback refresh keeps the draft clean and restores its playback position", async ({ page }) => {
  await mockSettings(page);
  await page.addInitScript(() => { HTMLMediaElement.prototype.canPlayType = () => "probably"; });
  const draft = { id, title: "Private film", slug: "private-film", categoryId: "film", revision: 2, status: "draft",
    blocks: [{ type: "video", videoId: "preview-film", caption: "A retained original.", playbackUrl: "/test-video-preview?initial" }] };
  let previewRequests = 0;
  let saves = 0;
  await page.route(`**/api/admin/publishing/posts/${id}`, (route) => { if (route.request().method() === "PUT") saves++; return route.fulfill({ json: draft }); });
  await page.route("**/api/admin/publishing/videos/preview-film", (route) => route.fulfill({ json: { id: "preview-film", status: "ready" } }));
  await page.route("**/api/admin/publishing/videos/preview-film/preview", (route) => route.fulfill({ json: { playbackUrl: `/test-video-preview?renewal=${++previewRequests}` } }));
  await page.route("**/test-video-preview?*", (route) => route.fulfill({ status: 204 }));
  await signIn(page);
  await page.goto(`/admin/posts/${id}`);
  await expect(page.getByRole("textbox", { name: "Post body" })).toBeVisible();
  await expect.poll(() => previewRequests).toBe(1);
  await expect(page.getByRole("button", { name: "Save draft", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const video = page.locator("#post-preview video");
  await expect(video).toBeVisible();
  await video.evaluate((element: HTMLVideoElement) => {
    Object.defineProperty(element, "currentTime", { configurable: true, writable: true, value: 123.5 });
    Object.defineProperty(element, "duration", { configurable: true, value: 600 });
    Object.defineProperty(element, "paused", { configurable: true, value: false });
    element.play = () => Promise.resolve();
  });
  await page.getByRole("button", { name: "Refresh private playback: A retained original.", exact: true }).click();
  await expect.poll(() => previewRequests).toBe(2);
  await expect(page.getByRole("button", { name: "Refresh private playback: A retained original.", exact: true })).toBeEnabled();
  await video.evaluate((element: HTMLVideoElement) => { element.currentTime = 0; element.dispatchEvent(new Event("loadedmetadata")); });
  expect(await video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBe(123.5);
  await expect(page.getByRole("button", { name: "Save draft", exact: true })).toBeDisabled();
  expect(saves).toBe(0);
});

test("the video picker obtains and enforces the site's configured upload policy", async ({ page }) => {
  await mockSettings(page);
  const draft = { id, title: "A new film", slug: "a-new-film", categoryId: "film", revision: 0, status: "draft", blocks: [] };
  await page.route(`**/api/admin/publishing/posts/${id}`, (route) => route.fulfill({ json: draft }));
  let policyReads = 0;
  let creations = 0;
  await page.route("**/api/admin/publishing/video-policy", (route) => { policyReads++; return route.fulfill({ json: { maxBytes: 8, contentTypes: ["video/mp4"] } }); });
  await page.route("**/api/admin/publishing/videos", (route) => { creations++; return route.fulfill({ status: 500, json: { error: "Should not create an oversized upload." } }); });
  await signIn(page);
  await page.goto(`/admin/posts/${id}`);
  await page.getByRole("button", { name: "Add video", exact: true }).click();
  await expect(page.locator("#media-upload-status")).toContainText("Accepted formats: video/mp4");
  expect(policyReads).toBe(1);
  await page.getByLabel("Choose a file", { exact: true }).setInputFiles({ name: "original.mp4", mimeType: "video/mp4", buffer: Buffer.from("123456789") });
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.locator("#media-upload-status")).toContainText("configured size limit");
  expect(creations).toBe(0);
});

test("an ambiguous video creation resumes with its saved key and verifies the original sampled bytes", async ({ page }) => {
  await mockSettings(page);
  const draft = { id, title: "Resumable film", slug: "resumable-film", categoryId: "film", revision: 0, status: "draft",
    blocks: [{ type: "paragraph", text: "Writing continues during upload." }] };
  await page.route(`**/api/admin/publishing/posts/${id}`, (route) => {
    if (route.request().method() === "PUT") Object.assign(draft, route.request().postDataJSON(), { revision: draft.revision + 1 });
    return route.fulfill({ json: draft });
  });
  await page.route("**/api/admin/publishing/video-policy", (route) => route.fulfill({ json: { maxBytes: 1024, contentTypes: ["video/mp4"] } }));
  const creations: { idempotencyKey: string; fingerprint: string }[] = [];
  await page.route("**/api/admin/publishing/videos", (route) => {
    creations.push(route.request().postDataJSON());
    return creations.length === 1 ? route.abort("failed")
      : route.fulfill({ json: { id: "resumable-video", status: "uploading", partSize: 4 } });
  });
  let processing = false;
  await page.route("**/api/admin/publishing/videos/resumable-video", (route) => route.fulfill({ json: {
    id: "resumable-video", status: processing ? "processing" : "uploading", partSize: 4, parts: [{ partNumber: 1 }],
  } }));
  const requestedParts: number[] = [];
  await page.route("**/api/admin/publishing/videos/resumable-video/parts", (route) => {
    requestedParts.push(route.request().postDataJSON().partNumber);
    return route.fulfill({ json: { url: "http://127.0.0.1:4322/test-original-part" } });
  });
  await page.route("**/test-original-part", (route) => route.fulfill({ status: 200 }));
  await page.route("**/api/admin/publishing/videos/resumable-video/complete", (route) => {
    expect(route.request().postDataJSON()).toEqual({}); processing = true;
    return route.fulfill({ json: { id: "resumable-video", status: "processing" } });
  });
  const selectOriginal = (bytes: string) => page.evaluate((bytes) => {
    const input = document.querySelector<HTMLInputElement>("#post-media-file")!;
    const transfer = new DataTransfer(); transfer.items.add(new File([bytes], "original.mp4", { type: "video/mp4", lastModified: 42 }));
    input.files = transfer.files; input.dispatchEvent(new Event("change", { bubbles: true }));
  }, bytes);
  await signIn(page);
  await page.goto(`/admin/posts/${id}`);
  await page.getByRole("button", { name: "Add video", exact: true }).click();
  await expect(page.locator("#post-media-file")).toBeEnabled();
  await selectOriginal("abcdefgh");
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByRole("button", { name: "Reselect original to resume", exact: true })).toBeVisible();
  expect(creations).toHaveLength(1);
  expect(creations[0]?.idempotencyKey).toMatch(/^[a-f0-9-]{36}$/);
  await page.reload();
  await page.getByRole("button", { name: "Reselect original to resume", exact: true }).click();
  await expect(page.locator("#post-media-file")).toBeEnabled();
  await selectOriginal("abcdEfgh");
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.locator("#media-upload-status")).toContainText("not the original");
  expect(creations).toHaveLength(1);
  await selectOriginal("abcdefgh");
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.locator("#media-upload-status")).toContainText("Original uploaded");
  expect(creations).toHaveLength(2);
  expect(creations[1]).toMatchObject({ idempotencyKey: creations[0]!.idempotencyKey, fingerprint: creations[0]!.fingerprint });
  expect(requestedParts).toEqual([2]);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator("#post-status")).toContainText("Draft saved");
  await page.reload();
  await expect(page.locator('#post-body [data-content-type="video"]')).toHaveCount(1);
  expect(creations).toHaveLength(2);
});
