import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, type TestInfo } from "@playwright/test";
import {
  biography, editor, fillWorkspaceLists, openHomepageEditor, projectEditor, projectMenu, projectsToggle,
  saveEvidence, seed, test, usePoster, waitForRender,
} from "./fixtures";
import { backend } from "./ports";

async function audit(page: Page, info: TestInfo, name: string, surface: "artwork" | "public" | "cms") {
  await waitForRender(page);
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"])
    .analyze();
  const violations = [];
  const artworkContrast = [];
  for (const violation of result.violations) {
    for (const node of violation.nodes) {
      const target = node.target[0];
      const exempt = surface === "artwork" && violation.id === "color-contrast"
        && node.target.length === 1 && typeof target === "string"
        && await page.locator(target).evaluateAll(elements => {
          const art = document.querySelector(".artwork");
          if (elements.length !== 1 || !art || getComputedStyle(art).display === "none") return false;
          const bounds = art.getBoundingClientRect();
          return elements.every(element => element.closest(".biography")
            && [...element.getClientRects()].every(rect => rect.width > 0 && rect.height > 0
              && rect.left >= bounds.left && rect.right <= bounds.right && rect.top >= bounds.top && rect.bottom <= bounds.bottom));
        });
      if (exempt) artworkContrast.push({ exception: "ART-007", rule: violation.id, target, node });
      else violations.push({ rule: violation.id, impact: node.impact, target: node.target, summary: node.failureSummary });
    }
  }
  await saveEvidence(info, `${name}.axe.json`, JSON.stringify(result, null, 2), "application/json");
  if (surface === "artwork") {
    await saveEvidence(info, `${name}.ART-007.json`, JSON.stringify(artworkContrast, null, 2), "application/json");
  }
  expect.soft(violations, `${name}: WCAG 2.2 AA automated violations`).toEqual([]);
}

for (const width of [390, 1440]) {
  test(`ACCESS-001/003/024: public surfaces and open Projects at ${width}px`, async ({ page, request }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await usePoster(page);
    await seed(request, { hasResume: true, openingBlocks: [
      { type: "video", videoId: "broadcast", posterUrl: `${backend}/poster.png`, playbackUrl: `${backend}/film.m3u8`,
        caption: "Synthetic film for accessibility testing.",
        track: { kind: "captions", language: "en", vtt: "WEBVTT\n\n00:00.000 --> 00:02.000\n[Opening titles]" },
        transcript: "Opening titles." },
    ] });
    await page.goto("/");
    await expect(biography(page)).toBeVisible();
    await audit(page, info, "homepage", "artwork");
    await projectsToggle(page).press("Enter");
    await expect(projectMenu(page).getByRole("link", { name: "Screen test", exact: true })).toBeVisible();
    await audit(page, info, "open-projects", width < 1024 ? "public" : "artwork");
    await page.keyboard.press("Escape");
    await page.goto("/#contact");
    await expect(page.getByRole("region", { name: "Contact" })).toBeInViewport();
    await audit(page, info, "contact", "artwork");
    await page.goto("/work/broadcast");
    await expect(page.getByRole("button", { name: "Play video", exact: true })).toBeVisible();
    await page.getByText("Transcript", { exact: true }).click();
    await expect(page.getByText("Opening titles.", { exact: true })).toBeVisible();
    await audit(page, info, "film-and-transcript", "public");
    await page.goto("/work/not-a-fixture-project");
    await expect(page.getByRole("heading", { name: "Project not found" })).toBeVisible();
    await audit(page, info, "missing-project", "public");
  });
}

for (const [width, theme] of [[390, "dark"], [1440, "light"]] satisfies [number, "dark" | "light"][]) {
  test(`CMS-035: sign-in, homepage, project editor, publish review and Media at ${width}px in ${theme}`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme: theme });
    await page.goto("/admin");
    await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    await audit(page, info, "sign-in", "cms");
    await openHomepageEditor(page);
    await expect(editor(page)).toBeVisible();
    await audit(page, info, "homepage-editor", "cms");
    await fillWorkspaceLists(page);
    await page.goto(projectEditor);
    await expect(page.getByRole("textbox", { name: "Title", exact: true })).toHaveValue("Production diary");
    await audit(page, info, "project-editor", "cms");
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    const review = page.getByRole("dialog");
    await expect(review).toBeVisible();
    await expect(review.getByRole("button", { name: "Publish now" })).toBeEnabled();
    await audit(page, info, "publish-review", "cms");
    await page.keyboard.press("Escape");
    await expect(review).toBeHidden();
    await page.goto("/admin/media");
    await expect(page.getByText("No uploads here yet.")).toBeVisible();
    await audit(page, info, "media", "cms");
  });
}

test("ACCESS-021 and CMS-035: forced colours preserve keyboard access and hide decorative ink", { tag: "@chromium-only" }, async ({ page }, info) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/");
  expect(await page.evaluate(() => matchMedia("(forced-colors: active)").matches)).toBe(true);
  await expect(page.locator(".artwork")).toBeHidden();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  const first = biography(page).getByRole("link").first();
  await expect(first).toBeFocused();
  await expect(first).toHaveCSS("outline-style", "solid");
  await audit(page, info, "forced-colours-public", "public");
  await page.goto("/admin");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to editor", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Account", exact: true })).toBeFocused();
  await audit(page, info, "forced-colours-sign-in", "cms");
});
