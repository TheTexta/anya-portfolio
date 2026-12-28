import { expect, type Page, type TestInfo } from "@playwright/test";
import { access } from "node:fs/promises";
import {
  biography, editor, fillWorkspaceLists, openHomepageEditor, projectMenu, projectTitle,
  projectsToggle, seed, test, usePoster, waitForRender,
} from "./fixtures";

const mode = process.env.ANYA_VISUAL_MODE ?? "compare";
if (mode !== "compare" && mode !== "candidate") {
  throw new Error("ANYA_VISUAL_MODE must be compare or candidate.");
}

async function capture(page: Page, info: TestInfo, name: string, fullPage = false) {
  await waitForRender(page);
  const fileName = `${name}.png`;
  const options = {
    animations: "disabled",
    caret: "hide",
    scale: "css",
    fullPage,
  } satisfies Parameters<Page["screenshot"]>[0];
  if (mode === "compare") {
    expect(info.config.updateSnapshots, "approved references may only be installed after owner review").toBe("none");
    const baseline = info.snapshotPath(fileName, { kind: "screenshot" });
    await access(baseline).catch(() => {
      throw new Error(`Missing approved visual reference ${baseline}. Run with ANYA_VISUAL_MODE=candidate to collect a candidate for review.`);
    });
    // Match candidate mode's compositor warm-up before the exact comparison.
    await page.screenshot(options);
    await expect(page).toHaveScreenshot(fileName, { ...options, threshold: 0, maxDiffPixels: 0 });
  } else {
    await page.screenshot(options);
    const path = info.outputPath("candidate", fileName);
    await page.screenshot({ ...options, path });
    await info.attach(fileName, { path, contentType: "image/png" });
  }
}

const mainWidths = [390, 768, 1440];

for (const width of [390, 1440]) {
  test(`empty catalogue, outage and film recovery at ${width}px`, async ({ page, request }, info) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await usePoster(page);
    await seed(request, { withdrawn: ["broadcast", "screen-test", "audience-stories"] });
    await page.goto("/#all-projects");
    const directory = page.locator("#all-projects");
    await expect(directory.getByText("No published projects yet.")).toBeInViewport();
    await capture(page, info, `empty-directory-${width}`);
    await seed(request, { withdrawn: [], failWorkIndex: true });
    await page.reload();
    await expect(directory.getByRole("link", { name: "Retry" })).toBeInViewport();
    await capture(page, info, `unavailable-directory-${width}`);
    await seed(request, { failWorkIndex: false });
    const manifest = Promise.withResolvers<void>();
    await page.route("**/audience.m3u8", async route => {
      await manifest.promise;
      await route.fulfill({ status: 404, body: "" });
    });
    try {
      await page.goto("/work/audience-stories", { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: "Play video", exact: true }).click();
      await expect(page.getByText("Loading…", { exact: true })).toBeVisible();
      await capture(page, info, `loading-film-${width}`);
    } finally {
      manifest.resolve();
    }
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible({ timeout: 15000 });
    await capture(page, info, `failed-film-${width}`);
  });
}

for (const width of mainWidths) {
  test(`public visual references at ${width}px`, async ({ page, request }, info) => {
    await page.setViewportSize({ width, height: width < 640 ? 844 : 1000 });
    await usePoster(page);
    await seed(request, { hasResume: true });
    await page.goto("/");
    await expect(biography(page)).toBeVisible();
    await expect(page.locator("#folded-stripes")).toBeHidden();
    await capture(page, info, `homepage-${width}`);
    await projectsToggle(page).click();
    await expect(projectMenu(page).getByRole("link", { name: "Screen test", exact: true })).toBeVisible();
    await capture(page, info, `projects-menu-${width}`);
    await page.keyboard.press("Escape");
    await page.goto("/#selected-works");
    await expect(page.locator("#selected-works")).toBeInViewport();
    await expect(page.locator("#selected-works img").first()).toHaveJSProperty("naturalWidth", 16);
    await capture(page, info, `selected-work-${width}`);
    await page.goto("/#all-projects");
    await expect(page.locator("#all-projects")).toBeInViewport();
    await capture(page, info, `directory-${width}`);
    await page.goto("/#contact");
    await expect(page.getByRole("region", { name: "Contact" })).toBeInViewport();
    await capture(page, info, `contact-${width}`);
    await page.goto("/work/screen-test");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Screen test");
    await capture(page, info, `text-project-${width}`, true);
    await page.goto("/work/audience-stories");
    await expect(page.getByRole("button", { name: "Play video", exact: true })).toBeVisible();
    await capture(page, info, `film-project-${width}`);
    if (width !== 768) {
      expect((await page.goto("/work/not-a-fixture-project"))?.status()).toBe(404);
      await expect(page.getByRole("heading", { name: "Project not found" })).toBeVisible();
      await capture(page, info, `missing-project-${width}`);
    }
  });

  test(`CMS visual references at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width < 640 ? 844 : 1000 });
    await page.goto("/admin");
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    await capture(page, info, `sign-in-${width}`);
    await openHomepageEditor(page);
    await expect(editor(page)).toBeVisible();
    await capture(page, info, `homepage-editor-${width}`, true);
    await fillWorkspaceLists(page);
    await page.goto("/admin/posts");
    await expect(page.getByRole("link", { name: projectTitle, exact: true })).toBeVisible();
    await capture(page, info, `project-list-${width}`, true);
    await page.getByRole("link", { name: projectTitle, exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue(projectTitle);
    await capture(page, info, `project-editor-${width}`, true);
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByRole("dialog").getByRole("button", { name: "Publish now" })).toBeEnabled();
    await capture(page, info, `publish-review-${width}`);
    await page.goto("/admin/media");
    await expect(page.getByText("No uploads here yet.")).toBeVisible();
    await capture(page, info, `media-${width}`, true);
  });
}

test("special-width visual references for mobile reflow and navigation breakpoints", async ({ page }, info) => {
  await usePoster(page);
  for (const width of [320, 639, 640, 1023, 1024]) {
    await page.setViewportSize({ width, height: 700 });
    if (width < 1023) {
      await page.goto("/#contact");
      await expect(page.getByRole("region", { name: "Contact" })).toBeInViewport();
      await capture(page, info, `contact-${width}`);
    } else {
      await page.goto("/work/audience-stories");
      await projectsToggle(page).press("Enter");
      await expect(projectMenu(page).getByRole("link", { name: "Screen test", exact: true })).toBeVisible();
      await capture(page, info, `projects-menu-${width}`);
    }
  }
  await page.setViewportSize({ width: 320, height: 740 });
  await page.emulateMedia({ colorScheme: "dark" });
  await openHomepageEditor(page);
  await capture(page, info, "homepage-editor-dark-320", true);
});
