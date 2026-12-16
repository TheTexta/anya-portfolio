import { test, expect } from "@playwright/test";

test.use({ javaScriptEnabled: false });

test.beforeEach(async ({ context, request }) => {
  await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  const reset = await request.post("http://127.0.0.1:54329/__reset", { data: {} });
  expect(reset.ok()).toBe(true);
});

test("published work has exactly one production canonical without JavaScript", async ({ page }) => {
  const response = await page.goto("/work/screen-test?utm_source=example#credits");
  expect(response?.status()).toBe(200);
  expect(new URL(page.url()).origin).toBe("http://127.0.0.1:4322");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Screen test");
  // JavaScript is disabled, so this link must be present in the server HTML.
  await expect(page.locator('link[rel~="canonical"]')).toHaveCount(1);
  await expect(page.locator('head link[rel~="canonical"]')).toHaveAttribute(
    "href", "https://anya-portfolio-liard.vercel.app/work/screen-test",
  );
});

test("a genuinely missing work page stays 404 without a canonical", async ({ page }) => {
  const response = await page.goto("/work/unpublished-film?utm_source=example");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Project not found");
  await expect(page.locator('link[rel~="canonical"]')).toHaveCount(0);
});
