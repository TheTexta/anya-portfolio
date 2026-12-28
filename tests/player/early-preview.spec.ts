import { test, expect, type Page } from "@playwright/test";
import type { WorkPost } from "../../src/scripts/publishing-api";

const id = "00000000-0000-4000-8000-000000000654";
const film = "early-film";
const media = "http://127.0.0.1:54338/media";

async function openEditor(page: Page, options: { previewReady?: boolean; diagnostics?: boolean } = {}) {
  const state: { status: "processing" | "ready"; previewReady?: boolean } = { status: "processing", previewReady: options.previewReady };
  const draft: WorkPost = { id, title: "A private work in progress", slug: "private-work", categoryId: "film", revision: 0,
    status: "draft", blocks: [{ type: "video", videoId: film, caption: "Synthetic private film." }] };
  let reads = 0, previews = 0;
  const writes: unknown[] = [];
  await page.route("**/api/admin/publishing/categories", route => route.fulfill({ json: { categories: [{ id: "film", name: "Film projects" }] } }));
  await page.route(`**/api/admin/publishing/posts/${id}`, route => {
    if (route.request().method() === "PUT") {
      const payload = route.request().postDataJSON(); writes.push(payload);
      Object.assign(draft, payload, { revision: draft.revision + 1 });
    }
    return route.fulfill({ json: draft });
  });
  await page.route(`**/api/admin/publishing/videos/${film}`, route => {
    reads++;
    return route.fulfill({ json: { id: film, ...state, progress: { stage: "encoding", height: 270, percent: 60 } } });
  });
  await page.route(`**/api/admin/publishing/videos/${film}/preview`, route => {
    previews++;
    return route.fulfill({ json: {
      playbackUrl: `${media}/${state.status === "processing" ? "144p" : "master"}.m3u8?fresh=${previews}`,
      expiresAt: "2099-12-12T00:00:00.000Z",
    } });
  });
  await page.goto("/admin");
  await page.getByLabel("Email", { exact: true }).fill("anya@example.test");
  await page.getByLabel("Password", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Workspace" }).getByRole("link", { name: "Homepage", exact: true })).toBeVisible();
  await page.goto(`/admin/posts/${id}${options.diagnostics ? "?videoDiagnostics=1" : ""}`);
  await expect(page.getByRole("textbox", { name: "Project body" })).toBeVisible();
  return { state, draft, writes, reads: () => reads, previews: () => previews };
}

function measurements(page: Page) {
  const values: Record<string, unknown>[] = [];
  page.on("console", message => {
    if (message.type() === "info" && message.text().startsWith("[Anya film diagnostics]")) {
      void message.args()[1]?.jsonValue().then(value => values.push(value));
    }
  });
  return values;
}

test.beforeEach(async ({ context }) => {
  await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
});

for (const mode of ["native", "viewport"]) {
  test(`CMS-026/PLAYER-020: keyboard exits ${mode} fullscreen in the private project frame`, async ({ page }) => {
    const fixture = await openEditor(page, { previewReady: true });
    await expect.poll(fixture.previews).toBe(1);
    await page.getByRole("button", { name: "Preview", exact: true }).click();
    const preview = page.frameLocator("#post-preview iframe");
    const player = preview.locator(".video-player");
    const video = player.locator("video");
    await player.getByRole("button", { name: "Pause video", exact: true }).click();
    await expect(video).toHaveJSProperty("paused", true);
    if (mode === "viewport") await player.evaluate(node => Object.defineProperty(node, "requestFullscreen", { value: undefined }));
    const enter = player.getByRole("button", { name: "Enter fullscreen" });
    await enter.press("Space");
    await expect(player).toHaveAttribute("data-fullscreen", "true");
    if (mode === "native") await expect.poll(() => player.evaluate(node => document.fullscreenElement === node)).toBe(true);
    else await expect(player).toHaveAttribute("data-fullscreen-fallback", "true");
    await expect(player.getByRole("button", { name: "Exit fullscreen" })).toBeFocused();
    await page.keyboard.press("Space");
    await expect(enter).toBeFocused();
    await expect(video).toHaveJSProperty("paused", true);
    await page.getByRole("button", { name: "Back to writing" }).click();
    await expect(page.getByRole("textbox", { name: "Project body" })).toBeVisible();
  });
}

test("early variant previews preserve playback across polling and full readiness without persisting signed URLs", async ({ page }, info) => {
  test.setTimeout(45_000);
  const diagnostics = measurements(page);
  const fixture = await openEditor(page, { previewReady: true });
  await expect(page.locator("#video-job-list")).toContainText("Ready to preview");
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
  await expect.poll(fixture.previews).toBe(1);
  await expect(page.getByRole("button", { name: "Save draft", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = page.frameLocator("#post-preview iframe");
  const video = preview.locator("video");
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(.2);
  await expect(video).toHaveJSProperty("videoHeight", 144);
  await expect(video).not.toHaveAttribute("poster", /.+/);
  await expect(preview.locator("article")).toContainText("Other qualities are still processing");
  await preview.getByRole("button", { name: "Pause video", exact: true }).click();
  await preview.getByRole("button", { name: "Unmute audio", exact: true }).click();
  await video.evaluate((v: HTMLVideoElement) => { v.currentTime = 4; v.dataset.fixtureIdentity = "original"; });
  const source = await video.getAttribute("src");
  const reads = fixture.reads();
  await expect.poll(fixture.reads, { timeout: 8_000 }).toBeGreaterThan(reads);
  expect(fixture.previews()).toBe(1);
  expect(await video.getAttribute("src")).toBe(source);
  await expect(video).toHaveAttribute("data-fixture-identity", "original");
  await expect(video).toHaveJSProperty("paused", true);
  await expect(video).toHaveJSProperty("currentTime", 4);
  await expect(video).toHaveJSProperty("muted", false);

  await page.screenshot({ path: info.outputPath("early-preview-desktop.png"), fullPage: true, style: "astro-dev-toolbar {display:none!important}" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Mobile", exact: true }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("early-preview-mobile.png"), fullPage: true, style: "astro-dev-toolbar {display:none!important}" });
  fixture.state.status = "ready";
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeEnabled({ timeout: 8_000 });
  await expect.poll(fixture.previews).toBe(2);
  expect(await video.getAttribute("src")).toBe(source); // no automatic variant -> master replacement
  await expect(video).toHaveJSProperty("currentTime", 4);
  await expect(preview.locator("article")).not.toContainText("Other qualities are still processing");

  await preview.getByRole("button", { name: "Refresh private playback: Synthetic private film.", exact: true }).click();
  await expect.poll(fixture.previews).toBe(3);
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeCloseTo(4, 0);
  await expect(video).toHaveJSProperty("paused", true);
  await expect(video).toHaveJSProperty("muted", false);
  await page.getByRole("button", { name: "Back to writing", exact: true }).click();
  await page.getByLabel("Title", { exact: true }).fill("A private revision");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator("#post-status")).toContainText("Draft saved");
  expect(fixture.draft.blocks).toEqual([{ type: "video", videoId: film, caption: "Synthetic private film." }]);
  expect(JSON.stringify(fixture.writes)).not.toMatch(/playbackUrl|posterUrl|expiresAt|fresh=|previewReady/);
  const journal = await page.evaluate(id => localStorage.getItem(`anya:publishing:videos:${id}`), id);
  expect(journal).not.toMatch(/playbackUrl|posterUrl|expiresAt|fresh=|previewReady|durationMs/);
  expect(diagnostics).toEqual([]); // off without the explicit local flag
});

test("an older processing API without a marker waits for full readiness before requesting a private preview", async ({ page }) => {
  test.setTimeout(30_000);
  const fixture = await openEditor(page);
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = page.frameLocator("#post-preview iframe");
  await expect(preview.locator(".video-player")).toHaveCount(1);
  await expect(preview.locator(".video-player")).toBeHidden();
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
  const reads = fixture.reads();
  await expect.poll(fixture.reads, { timeout: 8_000 }).toBeGreaterThan(reads);
  expect(fixture.previews()).toBe(0);
  fixture.state.status = "ready";
  await expect.poll(fixture.previews, { timeout: 8_000 }).toBe(1);
  await expect(preview.locator("video")).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeEnabled();
});

test("opt-in local diagnostics receive real player frames and transfer summaries without network or persistence", async ({ page }) => {
  const diagnostics = measurements(page);
  await openEditor(page, { previewReady: true, diagnostics: true });
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect.poll(() => diagnostics.some(value => value.type === "first-frame")).toBe(true);
  const video = page.frameLocator("#post-preview iframe").locator("video");
  await video.evaluate(v => v.dispatchEvent(new Event("waiting")));
  await expect.poll(() => diagnostics.some(value => value.type === "rebuffer")).toBe(true);
  await video.evaluate(v => v.dispatchEvent(new CustomEvent("playback-unavailable")));
  await expect.poll(() => diagnostics.some(value => value.type === "playback-error" && value.reason === "source-error")).toBe(true);
  await page.getByRole("button", { name: "Back to writing", exact: true }).click();

  await page.route("**/api/admin/publishing/video-policy", route => route.fulfill({ json: { maxBytes: 8, contentTypes: ["video/mp4"] } }));
  await page.route("**/api/admin/publishing/videos", route => route.fulfill({ json: { id: "measured-upload", status: "uploading" } }));
  await page.route("**/api/admin/publishing/videos/measured-upload", route => route.fulfill({ json: {
    id: "measured-upload", status: "uploading", partSize: 4, parts: [{ partNumber: 1 }],
  } }));
  await page.route("**/api/admin/publishing/videos/measured-upload/parts", route => route.fulfill({ json: { url: "http://127.0.0.1:54338/measured-part" } }));
  await page.route("**/measured-part", route => route.fulfill({ status: 200 }));
  await page.route("**/api/admin/publishing/videos/measured-upload/complete", route => route.fulfill({ json: {
    id: "measured-upload", status: "processing",
  } }));
  await page.getByRole("button", { name: "Add video", exact: true }).click();
  await expect(page.getByLabel("Choose a file", { exact: true })).toBeEnabled();
  await page.getByLabel("Choose a file", { exact: true }).setInputFiles({ name: "private-original.mp4", mimeType: "video/mp4", buffer: Buffer.from("12345678") });
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect.poll(() => diagnostics.some(value => value.type === "upload")).toBe(true);
  expect(diagnostics.find(value => value.type === "upload")).toMatchObject({ outcome: "completed", resumedParts: 1, retries: 0, completion: "confirmed" });
  expect(diagnostics.filter(value => "durationMs" in value).every(value => typeof value.durationMs === "number" && value.durationMs >= 0)).toBe(true);
  expect(JSON.stringify(diagnostics)).not.toMatch(/private-original|measured-upload|early-film|fresh=|https?:|stack|playbackUrl/);
  const journal = await page.evaluate(id => localStorage.getItem(`anya:publishing:videos:${id}`), id);
  expect(journal).not.toMatch(/durationMs|resumedParts|completion|first-frame/);
});
