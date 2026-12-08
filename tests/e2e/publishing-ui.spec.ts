import { test, expect, type Page } from "@playwright/test";
import { mkdir, open, unlink } from "node:fs/promises";
import type { WorkBlock } from "../../src/scripts/publishing-api";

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
async function openEditor(page: Page, blocks: WorkBlock[] = []) {
  await mockSettings(page);
  const draft = { id, title: "A working draft", slug: "a-working-draft", categoryId: "film", revision: 0, status: "draft", blocks };
  await page.route(`**/api/admin/publishing/posts/${id}`, (route) => {
    if (route.request().method() === "PUT") Object.assign(draft, route.request().postDataJSON(), { revision: draft.revision + 1 });
    return route.fulfill({ json: draft });
  });
  await signIn(page);
  await page.goto(`/admin/posts/${id}`);
  await expect(page.getByRole("textbox", { name: "Post body" })).toBeVisible();
  return draft;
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

test("opening a draft on another device shows confirmed bytes without a local upload journal", async ({ page }) => {
  await page.route("**/api/admin/publishing/videos/remote-film", (route) => route.fulfill({ json: {
    id: "remote-film", status: "uploading", size: 16, partSize: 4, parts: [{ partNumber: 1 }],
  } }));
  await openEditor(page, [{ type: "video", videoId: "remote-film" }]);
  await expect(page.locator("#video-job-list [data-progress]")).toHaveText("25% · Original upload");
  await expect(page.getByRole("button", { name: "Reselect original to resume" })).toHaveCount(0);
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
  await page.route("**/api/admin/publishing/video-policy", (route) => { policyReads++; return route.fulfill({ json: { maxBytes: 8, contentTypes: ["video/mp4"], maxDurationSeconds: 1800 } }); });
  await page.route("**/api/admin/publishing/videos", (route) => { creations++; return route.fulfill({ status: 500, json: { error: "Should not create an oversized upload." } }); });
  await signIn(page);
  await page.goto(`/admin/posts/${id}`);
  await page.getByRole("button", { name: "Add video", exact: true }).click();
  await expect(page.locator("#media-upload-help")).toHaveText("MP4 · 8 bytes · 30 min max");
  await expect(page.locator("#media-upload-status")).toBeHidden();
  expect(policyReads).toBe(1);
  await page.getByLabel("Choose a file", { exact: true }).setInputFiles({ name: "original.mp4", mimeType: "video/mp4", buffer: Buffer.from("123456789") });
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.locator("#media-upload-status")).toContainText("configured size limit");
  expect(creations).toBe(0);
});

test("a 10 GiB video can resume at part 320; one extra byte is refused", async ({ page }, testInfo) => {
  const partSize = 32 * 1024 ** 2, maxBytes = 10 * 1024 ** 3;
  const path = testInfo.outputPath("boundary.mp4");
  await mkdir(testInfo.outputDir, { recursive: true });
  const source = await open(path, "wx");
  try {
    // A sparse real File exercises browser offsets beyond 32 bits without
    // allocating a 10 GiB buffer or requiring a production upload.
    await source.truncate(maxBytes + 1);
    await page.route("**/api/admin/publishing/video-policy", route => route.fulfill({
      json: { maxBytes, maxDurationSeconds: 1800, contentTypes: ["video/mp4"] },
    }));
    let creations = 0;
    await page.route("**/api/admin/publishing/videos", route => {
      expect(route.request().postDataJSON().size).toBe(maxBytes);
      creations++;
      return route.fulfill({ json: { id: "boundary-video", status: "uploading", partSize } });
    });
    await page.route("**/api/admin/publishing/videos/boundary-video", route => route.fulfill({ json: {
      id: "boundary-video", status: "uploading", size: maxBytes, partSize,
      parts: Array.from({ length: 319 }, (_, i) => ({ partNumber: i + 1 })),
    } }));
    const parts: number[] = [];
    await page.route("**/api/admin/publishing/videos/boundary-video/parts", route => {
      parts.push(route.request().postDataJSON().partNumber);
      return route.fulfill({ json: { url: "http://127.0.0.1:4322/boundary-last-part" } });
    });
    await page.route("**/boundary-last-part", route => {
      const bytes = route.request().postDataBuffer();
      expect(bytes?.length).toBe(partSize);
      expect(bytes?.at(-1)).toBe(0x7b);
      return route.fulfill({ status: 200 });
    });
    await page.route("**/api/admin/publishing/videos/boundary-video/complete", route => route.fulfill({
      json: { id: "boundary-video", status: "processing", progress: { stage: "queued" } },
    }));
    await openEditor(page);
    await page.getByRole("button", { name: "Add video", exact: true }).click();
    await expect(page.locator("#media-upload-help")).toHaveText("MP4 · 10 GiB · 30 min max");
    const picker = page.getByLabel("Choose a file", { exact: true });
    const upload = page.getByRole("button", { name: "Upload", exact: true });
    await picker.setInputFiles(path);
    await upload.click();
    await expect(page.locator("#media-upload-status")).toContainText("configured size limit");
    expect(creations).toBe(0);

    await picker.setInputFiles([]);
    await source.truncate(maxBytes);
    await source.write(Buffer.from([0x7b]), 0, 1, maxBytes - 1);
    await picker.setInputFiles(path);
    await upload.click();
    await expect(page.locator("#video-job-list [data-progress]")).toHaveText("Queued");
    expect(creations).toBe(1);
    expect(parts).toEqual([320]);
  } finally {
    await source.close();
    await unlink(path);
  }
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
  const creations: { idempotencyKey: string; fingerprint: string; contentType: string }[] = [];
  await page.route("**/api/admin/publishing/videos", (route) => {
    creations.push(route.request().postDataJSON());
    return creations.length === 1 ? route.abort("failed")
      : route.fulfill({ json: { id: "resumable-video", status: "uploading", partSize: 4 } });
  });
  let processing = false;
  await page.route("**/api/admin/publishing/videos/resumable-video", (route) => route.fulfill({ json: {
    id: "resumable-video", status: processing ? "processing" : "uploading", partSize: 4, parts: [{ partNumber: 1 }],
    progress: processing ? { stage: "encoding", height: 720, percent: 57 } : undefined,
  } }));
  const requestedParts: number[] = [];
  let authorizePart!: () => void;
  const authorization = new Promise<void>((resolve) => { authorizePart = resolve; });
  await page.route("**/api/admin/publishing/videos/resumable-video/parts", async (route) => {
    requestedParts.push(route.request().postDataJSON().partNumber);
    await authorization;
    return route.fulfill({ json: { url: "http://127.0.0.1:4322/test-original-part" } });
  });
  await page.route("**/test-original-part", (route) => route.fulfill({ status: 200 }));
  await page.route("**/api/admin/publishing/videos/resumable-video/complete", (route) => {
    expect(route.request().postDataJSON()).toEqual({}); processing = true;
    return route.fulfill({ json: { id: "resumable-video", status: "processing", progress: { stage: "queued" } } });
  });
  const selectOriginal = (bytes: string) => page.evaluate((bytes) => {
    const input = document.querySelector<HTMLInputElement>("#post-media-file")!;
    const transfer = new DataTransfer(); transfer.items.add(new File([bytes], "original.m4v", { type: "video/x-m4v", lastModified: 42 }));
    input.files = transfer.files; input.dispatchEvent(new Event("change", { bubbles: true }));
  }, bytes);
  await signIn(page);
  await page.goto(`/admin/posts/${id}`);
  await page.getByRole("button", { name: "Add video", exact: true }).click();
  await expect(page.locator("#post-media-file")).toBeEnabled();
  await expect(page.locator("#media-upload-help")).toHaveText("MP4 · 1,024 bytes");
  await selectOriginal("abcdefgh");
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByRole("button", { name: "Reselect original to resume", exact: true })).toBeVisible();
  await expect(page.locator("#media-upload-panel")).toBeHidden();
  await expect(page.locator("#video-job-list [role=alert]")).toHaveCount(1);
  expect(creations).toHaveLength(1);
  expect(creations[0]?.idempotencyKey).toMatch(/^[a-f0-9-]{36}$/);
  expect(creations[0]?.contentType).toBe("video/mp4");
  expect(await page.evaluate((id) => JSON.parse(localStorage.getItem(`anya:publishing:videos:${id}`)!)[0].file.type, id)).toBe("video/x-m4v");
  let releaseDraft!: () => void;
  const delayedDraft = new Promise<void>((resolve) => { releaseDraft = resolve; });
  await page.route(`**/api/admin/publishing/posts/${id}`, async (route) => {
    await delayedDraft; await route.fallback();
  }, { times: 1 });
  const loadingDraft = page.waitForRequest(`**/api/admin/publishing/posts/${id}`);
  await page.reload({ waitUntil: "domcontentloaded" }); await loadingDraft;
  await expect(page.locator("#video-jobs")).toBeHidden();
  releaseDraft();
  await page.getByRole("button", { name: "Reselect original to resume", exact: true }).click();
  await expect(page.locator("#post-media-file")).toBeEnabled();
  await selectOriginal("abcdEfgh");
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.locator("#media-upload-status")).toContainText("not the original");
  expect(creations).toHaveLength(1);
  await selectOriginal("abcdefgh");
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.locator("#video-job-list [data-progress]")).toHaveText("50% · Uploading part 2/2");
  authorizePart();
  await expect(page.locator("#video-job-list [data-progress]")).toHaveText("Queued");
  await expect(page.locator("#video-job-list progress")).not.toHaveAttribute("value", /.+/);
  await expect(page.locator("#media-upload-panel")).toBeHidden();
  expect(creations).toHaveLength(2);
  expect(creations[1]).toMatchObject({ idempotencyKey: creations[0]!.idempotencyKey, fingerprint: creations[0]!.fingerprint, contentType: "video/mp4" });
  expect(requestedParts).toEqual([2]);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator("#post-status")).toContainText("Draft saved");
  await page.reload();
  await expect(page.locator('#post-body [data-content-type="video"]')).toHaveCount(1);
  await expect(page.locator("#video-job-list [data-progress]")).toHaveText("57% · Encoding 720p");
  await expect(page.locator("#video-job-list progress")).toHaveAttribute("value", "57");
  expect(creations).toHaveLength(2);
});

test("slash commands filter the four supported blocks and replace queries with keyboard-selected H2 and paragraph blocks", async ({ page }) => {
  const draft = await openEditor(page);
  const body = page.getByRole("textbox", { name: "Post body" });
  await expect(page.locator("#post-status")).toBeHidden();
  await body.click(); await page.keyboard.type("/");
  const menu = page.getByRole("listbox", { name: "Block commands" });
  await expect(menu.getByRole("option")).toHaveText(["Paragraph", "Heading (H2)", "Image", "Video"]);
  await expect(body).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("End");
  await expect(menu.getByRole("option", { name: "Video", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home"); await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
  await expect(menu).toBeHidden();
  await expect(page.locator('#post-body [data-content-type="heading"]')).toHaveCount(1);
  await page.keyboard.type("Section");
  await page.keyboard.press("Enter"); await page.keyboard.type("/text");
  await expect(menu.getByRole("option")).toHaveText(["Paragraph"]);
  await page.keyboard.press("Enter"); await page.keyboard.type("Body copy.");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator("#post-status")).toHaveText("Draft saved. Not published.");
  expect(draft.blocks).toEqual([{ type: "heading", text: "Section" }, { type: "paragraph", text: "Body copy." }]);
  await page.getByLabel("Title", { exact: true }).fill("Changed after saving");
  await expect(page.locator("#post-status")).toBeHidden();
  await page.getByRole("button", { name: "Add heading", exact: true }).click();
  await expect(page.locator('#post-body [data-content-type="heading"]')).toHaveCount(2);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator('#post-body [data-content-type="heading"]')).toHaveCount(1);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(page.locator('#post-body [data-content-type="heading"]')).toHaveCount(2);
});

test("Escape dismisses a no-match slash menu without swallowing literal text or normal editing", async ({ page }) => {
  const draft = await openEditor(page);
  const body = page.getByRole("textbox", { name: "Post body" });
  await body.click(); await page.keyboard.type("/not-a-command");
  await expect(page.getByText("No matching blocks", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox", { name: "Block commands" })).toBeHidden();
  await expect(body).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.type(" literal");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator("#post-status")).toContainText("Draft saved");
  expect(draft.blocks).toEqual([{ type: "paragraph", text: "/not-a-command literal" }]);
});

test("a delayed slash image replaces its query block at the chosen position after the caret moves", async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  let uploading = false;
  await page.route("**/api/admin/publishing/images", async (route) => {
    uploading = true; await pending;
    return route.fulfill({ json: { id: "anchored-image", url: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" } });
  });
  const draft = await openEditor(page, [{ type: "paragraph", text: "Before" }, { type: "paragraph", text: "" }, { type: "paragraph", text: "After" }]);
  const paragraphs = page.locator('#post-body [data-content-type="paragraph"]');
  await paragraphs.nth(1).locator(".bn-inline-content").click({ position: { x: 2, y: 10 } });
  await expect(page.locator("#block-current")).toHaveText("Block 2: paragraph");
  await page.keyboard.type("/photo");
  await expect(paragraphs.nth(1)).toHaveText("/photo");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("listbox", { name: "Block commands" })).toBeHidden();
  await page.getByLabel("Choose a file", { exact: true }).setInputFiles({ name: "still.png", mimeType: "image/png", buffer: Buffer.from("fixture image") });
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect.poll(() => uploading).toBe(true);
  await paragraphs.nth(2).locator(".bn-inline-content").click(); await page.keyboard.press("End"); await page.keyboard.type(" — still writing");
  release();
  await expect(page.locator('#post-body [data-content-type="image"]')).toHaveCount(1);
  await expect(page.locator("#post-body .bn-block-content")).toHaveCount(3);
  await page.getByLabel("Image description", { exact: true }).fill("An anchored still.");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator("#post-status")).toContainText("Draft saved");
  expect(draft.blocks).toEqual([
    { type: "paragraph", text: "Before" }, { type: "image", assetId: "anchored-image", alt: "An anchored still." },
    { type: "paragraph", text: "After — still writing" },
  ]);
});

test("a delayed video creation anchors the slash block and canonicalizes an empty browser MIME", async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  let creation: { contentType: string } | undefined;
  await page.route("**/api/admin/publishing/video-policy", (route) => route.fulfill({ json: { maxBytes: 1024, contentTypes: ["video/quicktime"] } }));
  await page.route("**/api/admin/publishing/videos", async (route) => {
    creation = route.request().postDataJSON(); await pending;
    return route.fulfill({ json: { id: "anchored-video", status: "uploading" } });
  });
  let processing = false;
  await page.route("**/api/admin/publishing/videos/anchored-video", (route) => route.fulfill({ json: {
    id: "anchored-video", status: processing ? "processing" : "uploading", partSize: 4, parts: [],
  } }));
  await page.route("**/api/admin/publishing/videos/anchored-video/parts", (route) => route.fulfill({ json: { url: "http://127.0.0.1:4322/test-anchored-part" } }));
  await page.route("**/test-anchored-part", (route) => route.fulfill({ status: 200 }));
  await page.route("**/api/admin/publishing/videos/anchored-video/complete", (route) => {
    processing = true; return route.fulfill({ json: { id: "anchored-video", status: "processing" } });
  });
  const draft = await openEditor(page, [{ type: "paragraph", text: "Before" }, { type: "paragraph", text: "" }, { type: "paragraph", text: "After" }]);
  const paragraphs = page.locator('#post-body [data-content-type="paragraph"]');
  await paragraphs.nth(1).locator(".bn-inline-content").click({ position: { x: 2, y: 10 } });
  await expect(page.locator("#block-current")).toHaveText("Block 2: paragraph");
  await page.keyboard.type("/vid");
  await expect(paragraphs.nth(1)).toHaveText("/vid");
  await page.keyboard.press("Enter");
  await expect(page.locator("#post-media-file")).toBeEnabled();
  await expect(page.locator("#post-media-file")).toHaveAttribute("accept", /\.mov/);
  await page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>("#post-media-file")!;
    const transfer = new DataTransfer(); transfer.items.add(new File(["abcdefgh"], "original.MOV", { type: "", lastModified: 42 }));
    input.files = transfer.files;
  });
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect.poll(() => creation?.contentType).toBe("video/quicktime");
  await paragraphs.nth(2).locator(".bn-inline-content").click(); await page.keyboard.press("End"); await page.keyboard.type(" — still writing");
  release();
  await expect(page.locator("#video-job-list")).toContainText("Processing");
  await expect(page.locator("#post-body .bn-block-content")).toHaveCount(3);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator("#post-status")).toContainText("Draft saved");
  expect(draft.blocks).toEqual([
    { type: "paragraph", text: "Before" }, { type: "video", videoId: "anchored-video" }, { type: "paragraph", text: "After — still writing" },
  ]);
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
});

test("conditional load/save errors remain visible and saving a published post stays private", async ({ page }) => {
  await mockSettings(page);
  const draft = { id, title: "Published film", slug: "published-film", categoryId: "film", revision: 2, status: "published", blocks: [{ type: "paragraph", text: "Original" }] };
  let reads = 0; let writes = 0;
  await page.route(`**/api/admin/publishing/posts/${id}`, (route) => {
    if (route.request().method() === "GET" && ++reads === 1) return route.fulfill({ status: 503, json: { error: "Draft unavailable. Try loading again." } });
    if (route.request().method() === "PUT") {
      if (++writes === 1) return route.fulfill({ status: 409, json: { error: "Draft changed elsewhere. Reload before saving." } });
      Object.assign(draft, route.request().postDataJSON(), { revision: draft.revision + 1 });
    }
    return route.fulfill({ json: draft });
  });
  await signIn(page); await page.goto(`/admin/posts/${id}`);
  await expect(page.locator("#post-status")).toHaveText("Draft unavailable. Try loading again.");
  await page.getByRole("button", { name: "Try loading again", exact: true }).click();
  await expect(page.locator("#post-status")).toBeHidden();
  await expect(page.getByRole("button", { name: "Update published post", exact: true })).toBeVisible();
  await page.getByLabel("Title", { exact: true }).fill("Private revision");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator("#post-status")).toHaveText("Draft changed elsewhere. Reload before saving.");
  await page.getByLabel("Title", { exact: true }).fill("Still private");
  await expect(page.locator("#post-status")).toHaveText("Draft changed elsewhere. Reload before saving.");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator("#post-status")).toHaveText("Draft saved. Published version unchanged.");
});

test.describe("touch block commands", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("touch selection keeps the query selection and cancellation creates no extra block", async ({ page }) => {
    await openEditor(page);
    const body = page.getByRole("textbox", { name: "Post body" });
    await body.tap(); await page.keyboard.type("/h2");
    await page.getByRole("option", { name: "Heading (H2)", exact: true }).tap();
    await expect(page.locator('#post-body [data-content-type="heading"]')).toHaveCount(1);
    await expect(page.locator('#post-body [data-content-type="heading"] h2')).toHaveCSS("font-size", "24px");
    await page.keyboard.type("/image");
    const menu = page.getByRole("listbox", { name: "Block commands" });
    await expect(menu).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await mkdir(".impeccable/review", { recursive: true });
    await page.screenshot({ path: ".impeccable/review/post-commands-mobile.png", style: "astro-dev-toolbar {display:none!important}" });
    await page.getByRole("option", { name: "Image", exact: true }).tap();
    await expect(page.locator("#media-upload-panel")).toBeVisible();
    await page.getByRole("button", { name: "Close", exact: true }).tap();
    await expect(page.locator("#post-body .bn-block-content")).toHaveCount(1);
    await expect(body).toHaveText("");
    await expect(page.getByRole("button", { name: "Save draft", exact: true })).toBeDisabled();
  });
});
