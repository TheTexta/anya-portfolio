import { expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resumePdf } from "../fixtures/resume";
import {
  biography, editor, fillWorkspaceLists, localOnly, openHomepageEditor, projectEditor, projectId, projectMenu,
  projectsToggle, projectTitle, seed, signIn, tabThroughLinks, test, workspace,
} from "./fixtures";
import { origin } from "./ports";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
});

test("ACCESS-005: finishing page load keeps focus on the link reached after Skip to content", async ({ page }) => {
  let resume!: () => void;
  const scripts = new Promise<void>(resolve => { resume = resolve; });
  await page.route("**/*", async route => {
    if (route.request().resourceType() === "script") await scripts;
    await route.fallback();
  });
  const article = page.getByRole("article");
  const credits = article.getByRole("link", { name: "credits" });
  try {
    await page.goto("/work/screen-test", { waitUntil: "commit" });
    await expect(article).toBeVisible();
    await tabThroughLinks(page);
    await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(article).toBeFocused();
    await tabThroughLinks(page);
    await expect(credits).toBeFocused();
    expect(await page.evaluate(() => document.readyState)).not.toBe("complete");
  } finally {
    resume();
  }
  await page.waitForLoadState("load");
  await expect(credits).toBeFocused();
});

test("ACCESS-005, ACCESS-012 and INTERACT-004: keyboard reading, project navigation and Back", async ({ page }) => {
  expect((await page.goto("/?variant=d"))?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Anya Kasuri");
  await expect(page.locator(".artwork")).toHaveAttribute("aria-hidden", "true");
  const skip = page.getByRole("link", { name: "Skip to content", exact: true });
  await tabThroughLinks(page);
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Enter");
  await expect(biography(page)).toBeFocused();
  const biographyLink = biography(page).getByRole("link", { name: "Post-Credits Editor-in-Chief." });
  await tabThroughLinks(page);
  await expect(biography(page).getByRole("link").first()).toBeFocused();
  await tabThroughLinks(page);
  await expect(biographyLink).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/work/screen-test");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Screen test");
  await tabThroughLinks(page);
  await expect(skip).toBeFocused();
  await page.keyboard.press("Enter");
  const article = page.getByRole("article");
  await expect(article).toBeFocused();
  await tabThroughLinks(page);
  await expect(article.getByRole("link").first()).toBeFocused();

  await page.goBack();
  // Skip may create its own native history entry, depending on the browser.
  if (new URL(page.url()).pathname === "/work/screen-test") await page.goBack();
  await expect(biographyLink).toBeFocused();
  await expect(biographyLink).toBeInViewport({ ratio: 1 });
});

for (const width of [390, 1440]) {
  test(`ACCESS-006, NAV-013 and INTERACT-004: long Projects menu, Escape and Back at ${width}px`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 400 });
    await seed(request, { longIndex: true });
    await page.goto("/");
    const toggle = projectsToggle(page);
    const menu = projectMenu(page);
    await toggle.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(toggle).toBeFocused();
    await expect(page.getByRole("main", { includeHidden: true })).toHaveJSProperty("inert", width < 1024);
    await tabThroughLinks(page);
    await expect(menu.getByRole("link").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(toggle).toBeFocused();
    await expect(menu).toBeHidden();
    await toggle.press("Enter");
    const last = menu.getByRole("link", { name: "Film 21", exact: true });
    await last.scrollIntoViewIfNeeded();
    await last.click();
    await expect(page).toHaveURL("/work/film-21");
    await toggle.press("Enter");
    await expect(last).toHaveAttribute("aria-current", "page");
    await page.keyboard.press("Escape");
    await page.goBack();
    await expect(last).toBeFocused();
    await expect(last).toBeInViewport({ ratio: 1 });
    const focusBox = await last.evaluate(link => {
      const rect = link.getBoundingClientRect();
      const header = document.querySelector("header");
      const scrollArea = link.closest("#project-list, .overflow-y-auto");
      const visible = scrollArea?.getBoundingClientRect();
      return {
        above: rect.top - Math.max(header?.getBoundingClientRect().bottom ?? 0, visible?.top ?? 0),
        below: Math.min(innerHeight, visible?.bottom ?? innerHeight) - rect.bottom,
      };
    });
    expect(focusBox.above, "space for the 2px outline and 3px offset above the link").toBeGreaterThanOrEqual(5);
    expect(focusBox.below, "space for the 2px outline and 3px offset below the link").toBeGreaterThanOrEqual(5);
  });
}

test("ACCESS-015/016: missing project, unavailable catalogue and recovery are distinct", async ({ page, request }) => {
  const missing = await page.goto("/work/not-a-fixture-project");
  expect(missing?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Project not found" })).toBeVisible();
  await expect(page.getByText(/moved|removed/i)).toBeVisible();
  await expect(page.getByRole("link", { name: "Retry", exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "All projects", exact: true }).click();
  await expect(page).toHaveURL("/#all-projects");

  await seed(request, { failWorkIndex: true });
  await page.reload();
  const directory = page.locator("#all-projects");
  await expect(directory.getByRole("heading", { name: "All projects", exact: true })).toBeVisible();
  await expect(directory.getByText(/temporarily unavailable/i)).toBeVisible();
  await projectsToggle(page).press("Enter");
  await expect(projectMenu(page).getByRole("link", { name: "Retry", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await seed(request, { failWorkIndex: false });
  await directory.getByRole("link", { name: "Retry", exact: true }).click();
  await expect(directory.getByRole("link", { name: "Screen test", exact: true })).toBeVisible();
  await expect(directory.getByRole("link", { name: "Retry", exact: true })).toHaveCount(0);
});

test.describe("without scripts", () => {
  test.use({ javaScriptEnabled: false });
  test("ACCESS-023: native project menu, return, Contact and verified PDF download", async ({ page, request }) => {
    await seed(request, { hasResume: true });
    await page.goto("/");
    await expect(biography(page).getByRole("link").first()).toBeVisible();
    await expect(page.locator(".artwork")).toBeVisible();
    await expect(page.locator("#folded-stripes")).toBeHidden();
    await projectsToggle(page).press("Enter");
    await projectMenu(page).getByRole("link", { name: "Screen test", exact: true }).click();
    await expect(page).toHaveURL("/work/screen-test");
    await page.getByRole("link", { name: "All projects", exact: true }).click();
    await expect(page.locator("#all-projects")).toBeInViewport();
    await page.getByRole("banner").getByRole("link", { name: "Contact", exact: true }).click();
    const contact = page.getByRole("region", { name: "Contact" });
    await expect(contact.getByRole("link", { name: "email", exact: true })).toHaveAttribute("href", /^mailto:/);
    await expect(contact.getByRole("link", { name: "LinkedIn", exact: true })).toHaveAttribute("href", /^https:\/\/www\.linkedin\.com\//);
    const resume = contact.getByRole("link", { name: "résumé", exact: true });
    await expect(resume).toHaveAccessibleDescription("Downloads a PDF.");
    const downloaded = page.waitForEvent("download");
    await resume.click();
    expect(await readFile(await (await downloaded).path())).toEqual(resumePdf);
  });
});

test("CMS-006, CMS-013 and CMS-014: homepage autosave, review cancellation, navigation and denied access", async ({ page, browser }) => {
  const anonymous = await browser.newContext({ baseURL: origin, reducedMotion: "reduce" });
  try {
    await localOnly(anonymous);
    const publicPage = await anonymous.newPage();
    await publicPage.goto("/");
    await expect(biography(publicPage)).toBeVisible();
    const publishedText = await biography(publicPage).innerText();
    expect((await anonymous.request.get("/api/admin/homepage")).status()).toBe(401);

    await openHomepageEditor(page);
    const homepageState = await page.request.get("/api/admin/homepage");
    expect(homepageState.status(), "the editor must be able to load private homepage state").toBe(200);
    const draftText = "Private notes about a fictional documentary rehearsal.";
    const saved = page.waitForResponse(response => {
      if (new URL(response.url()).pathname !== "/api/admin/homepage" || response.request().method() !== "POST") return false;
      return response.request().postDataJSON().action === "save";
    });
    await editor(page).fill(draftText);
    expect((await saved).ok(), "homepage autosave should succeed without a publish action").toBe(true);
    await publicPage.reload();
    await expect(biography(publicPage)).toHaveText(publishedText);

    await fillWorkspaceLists(page);
    const links = workspace(page).getByRole("link");
    await expect(links).toHaveText(["Homepage", "Projects", "Media"]);
    for (const [name, path] of [["Projects", "/admin/posts"], ["Media", "/admin/media"], ["Homepage", "/admin"]]) {
      await workspace(page).getByRole("link", { name, exact: true }).click();
      await expect(page).toHaveURL(path);
      await expect(workspace(page).getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
    }
    await expect(editor(page)).toHaveText(draftText);
    await page.getByRole("button", { name: /^Publish(?: changes)?$/ }).click();
    const review = page.getByRole("dialog").filter({ hasText: /Biography/i });
    await expect(review).toBeVisible();
    await review.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(review).toBeHidden();
    await publicPage.reload();
    await expect(biography(publicPage)).toHaveText(publishedText);

    await page.getByRole("button", { name: "Account", exact: true }).click();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    await signIn(page, "other@example.test");
    await expect(page.getByRole("alert")).toContainText("could not access");
    expect((await page.request.get("/api/admin/homepage")).status()).toBe(401);
    await expect(editor(page)).toHaveCount(0);
  } finally {
    await anonymous.close();
  }
});

test("CMS-026: the project draft is visible to an editor and denied to an anonymous reader", async ({ page, request }) => {
  const denied = await request.get(projectEditor, { maxRedirects: 0 });
  expect(denied.status()).toBe(302);
  expect(denied.headers()["location"]).toBe("/admin");
  expect((await request.get(`/api/admin/publishing/posts/${projectId}`)).status()).toBe(401);
  expect((await request.get("/work/production-diary")).status()).toBe(404);

  await openHomepageEditor(page);
  await fillWorkspaceLists(page);
  await page.goto(projectEditor);
  await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue(projectTitle);
  const preview = page.getByRole("button", { name: "Preview", exact: true });
  await preview.click();
  await expect(page.frameLocator("#post-preview iframe").getByText("Opening notes from a fictional rehearsal.", { exact: true })).toBeVisible();
  expect((await request.get("/work/production-diary")).status()).toBe(404);
});
