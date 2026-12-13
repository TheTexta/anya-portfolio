import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { chromium, expect, type Page } from "@playwright/test";
import ts from "typescript";
import type { openLibrary } from "../src/scripts/publishing-library";
import type { MediaLibraryItem, MediaLibraryPage } from "../src/lib/publishing/library.server";

// Opt-in: the normal unit-test step runs before CI installs browser binaries.
type HarnessWindow = Window & typeof globalThis & {
  openLibrary: typeof openLibrary;
  libraryCleanup: () => void;
  choices: { id: string; alt?: string }[];
};
const image = "00000000-0000-4000-8000-000000000301";
const nextImage = "00000000-0000-4000-8000-000000000302";
const item = (id = image): MediaLibraryItem => ({
  id, kind: "image", label: "On-set still", alt: "Anya behind the camera", createdAt: "2026-12-12T10:00:00Z",
  visibility: { draft: true, published: true, history: true, pending: false }, usageCount: 4,
  usedIn: [
    { postId: "project-id", title: "Public project", slug: "public-project", visibility: "published", revision: 1 },
    { postId: "project-id", title: "Private rewrite", slug: "public-project", visibility: "draft", revision: 3 },
    { postId: "project-id", title: "Old project", slug: "public-project", visibility: "history", revision: 0 },
  ],
});
const result = (items: MediaLibraryItem[], nextOffset: number | null = null): MediaLibraryPage => ({
  items, nextOffset, limit: 12, historyCoverage: "saved-drafts-and-publication-journal",
});

test("inline library: native keyboard selection, search/pages, empty/error recovery and teardown", async (t) => {
  // Compile only the browser modules; no dev server, bundler, or network.
  const script = (await Promise.all(["../lib/shared-cms/gallery", "publishing-api", "publishing-library"].map(async (name) => {
    const source = await readFile(new URL(`../src/scripts/${name}.ts`, import.meta.url), "utf8");
    return ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } })
      .outputText.replace(/^import .*;\n/gm, "").replace(/^export /gm, "");
  }))).join("\n");
  const css = await readFile(new URL("../src/lib/shared-cms/workspace.css", import.meta.url), "utf8");
  const browser = await chromium.launch({ headless: true });
  const requests: URL[] = [];
  let respond = async (_url: URL): Promise<{ status?: number; body: unknown }> => ({ body: result([item()]) });
  async function mount(page: Page, kind: "image" | "video" = "image") {
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, "https://anya.test");
      if (url.pathname === "/library") {
        return route.fulfill({ contentType: "text/html", body: '<!doctype html><html lang="en"><title>Library test</title><div id="host"></div><button>After library</button></html>' });
      }
      if (url.pathname === "/api/admin/publishing/media") {
        requests.push(url); const response = await respond(url);
        return route.fulfill({ status: response.status ?? 200, contentType: "application/json", body: JSON.stringify(response.body) });
      }
      assert.match(url.pathname, /^\/api\/admin\/publishing\/images\/[0-9a-f-]{36}$/);
      if (url.pathname.endsWith(nextImage)) return route.fulfill({
        contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="90"/>',
      });
      return route.fulfill({ status: 404, body: "" }); // exercise failed-image fallback
    });
    await page.goto("https://anya.test/library");
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: script });
    await page.evaluate((kind) => {
      const harness = window as HarnessWindow;
      harness.choices = [];
      harness.libraryCleanup = harness.openLibrary(document.getElementById("host")!, kind, (item) => harness.choices.push(item));
    }, kind);
  }
  try {
    await t.test("selects by keyboard, displays accurate saved-source states and only authenticated image URLs", async () => {
      respond = async () => ({ body: result([item()]) });
      const page = await browser.newPage();
      await mount(page);
      await expect(page.getByRole("button", { name: "Choose image: On-set still", exact: true })).toBeVisible();
      await expect(page.getByLabel("Search project, description or ID", { exact: true })).toBeFocused();
      await expect(page.getByText("Public project — Published, revision 1")).toBeVisible();
      await expect(page.getByText("Private rewrite — Current draft, revision 3")).toBeVisible();
      await expect(page.getByText("Old project — Retained history, revision 0")).toBeVisible();
      await expect(page.getByText("And 1 other saved placement.")).toBeVisible();
      await expect(page.getByRole("status")).toHaveText("1 image shown.");
      await expect(page.getByText(/Image preview unavailable/)).toBeVisible();
      const choose = page.getByRole("button", { name: "Choose image: On-set still", exact: true });
      await choose.focus(); await page.keyboard.press("Enter");
      assert.deepEqual(await page.evaluate(() => (window as HarnessWindow).choices), [{ id: image, alt: "Anya behind the camera" }]);
      await page.evaluate(() => (window as HarnessWindow).libraryCleanup());
      await expect(page.getByRole("region", { name: "Image library" })).toHaveCount(0);
      await page.close();
    });
    await t.test("fits private previews to their natural ratio and separates usage review from selection", async () => {
      respond = async () => ({ body: result([item(), { ...item(nextImage), label: "Portrait" }]) });
      const page = await browser.newPage({ viewport: { width: 320, height: 640 }, reducedMotion: "reduce" });
      await mount(page);
      const portrait = page.getByRole("button", { name: "Choose image: Portrait" });
      await expect(portrait.locator("img")).toHaveCSS("object-fit", "contain");
      await expect.poll(async () => {
        const box = await portrait.boundingBox();
        return box && box.width / box.height;
      }).toBeCloseTo(2 / 3, 2);
      await portrait.hover();
      await expect(page.locator(".cms-gallery-frame")).toHaveCSS("opacity", "1");
      await page.getByText("Portrait", { exact: true }).click();
      await expect(page.getByText(`ID: ${nextImage}`)).toBeVisible();
      assert.deepEqual(await page.evaluate(() => (window as HarnessWindow).choices), []);
      await page.close();
    });
    await t.test("paginates, restores earlier offset, submits literal search and explains empty results", async () => {
      respond = async (url) => ({
        body: url.searchParams.get("q") ? result([])
          : url.searchParams.get("offset") === "12" ? result([item(nextImage)])
            : result([item()], 12),
      });
      const page = await browser.newPage();
      await mount(page);
      const next = page.getByRole("button", { name: "Next", exact: true });
      await expect(next).toBeVisible();
      await next.focus(); await page.keyboard.press("Enter");
      await expect(page.getByText("Page 2", { exact: true })).toBeVisible();
      assert.equal(requests.at(-1)!.searchParams.get("offset"), "12");
      await expect(page.getByRole("button", { name: "Choose image: On-set still", exact: true })).toBeFocused();
      await page.getByRole("button", { name: "Previous", exact: true }).click();
      await expect(page.getByText("Page 1", { exact: true })).toBeVisible();
      assert.equal(requests.at(-1)!.searchParams.get("offset"), "0");
      const input = page.getByLabel("Search project, description or ID", { exact: true });
      await input.fill("Project %_"); await input.press("Enter");
      await expect(page.getByRole("status")).toHaveText("No matching media. Try another project, description or ID.");
      assert.equal(requests.at(-1)!.searchParams.get("q"), "Project %_");
      assert.equal(requests.at(-1)!.searchParams.get("offset"), "0");
      await expect(next).toBeHidden();
      await page.getByRole("button", { name: "Clear search", exact: true }).click();
      await expect(input).toHaveValue("");
      await expect(page.getByRole("status")).toHaveText("1 image shown.");
      assert.equal(requests.at(-1)!.searchParams.get("q"), "");
      assert.equal(requests.at(-1)!.searchParams.get("offset"), "0");
      await page.close();
    });
    await t.test("session errors retain the picker and retry recovers to empty upload guidance", async () => {
      respond = async () => ({ status: 401, body: { error: "Not authorized" } });
      const page = await browser.newPage();
      await mount(page, "video");
      await expect(page.getByRole("status")).toContainText("Your session has ended.");
      await expect(page.getByRole("status")).toContainText("Keep this tab open");
      respond = async () => ({ body: result([]) });
      await page.getByRole("button", { name: "Try loading again", exact: true }).click();
      await expect(page.getByRole("status")).toContainText("No videos in this library yet. Upload one");
      await expect(page.getByRole("button", { name: "Try loading again", exact: true })).toBeHidden();
      await page.close();
    });
    await t.test("teardown ignores late requests and leaves other host content untouched", async () => {
      let release!: () => void;
      const waiting = new Promise<void>((resolve) => { release = resolve; });
      let started!: () => void;
      const requestStarted = new Promise<void>((resolve) => { started = resolve; });
      respond = async () => { started(); await waiting; return { body: result([item()]) }; };
      const page = await browser.newPage();
      await mount(page);
      await requestStarted;
      await expect(page.getByRole("status")).toHaveText("Loading library…");
      await page.evaluate(() => {
        document.getElementById("host")!.append("Caller-owned content");
        (window as HarnessWindow).libraryCleanup();
      });
      const responseDone = page.waitForResponse((response) => response.url().includes("/media?"));
      release(); await responseDone;
      await expect(page.locator("#host")).toHaveText("Caller-owned content");
      assert.deepEqual(await page.evaluate(() => (window as HarnessWindow).choices), []);
      await page.close();
    });
    await t.test("rejects URL-shaped identifiers instead of creating arbitrary preview requests", async () => {
      respond = async () => ({ body: result([{ ...item(), id: "https://untrusted.example/asset" }]) });
      const page = await browser.newPage();
      await mount(page);
      await expect(page.getByRole("status")).toContainText("invalid item");
      await expect(page.getByRole("button", { name: "Try loading again", exact: true })).toBeVisible();
      await expect(page.locator("img")).toHaveCount(0);
      await page.close();
    });
  } finally { await browser.close(); }
});
