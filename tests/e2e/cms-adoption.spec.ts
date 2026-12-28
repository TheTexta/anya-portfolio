import { test, expect, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";

const evidence = process.env.ANYA_ADOPTION_EVIDENCE || ".impeccable/review/cms-adoption";
const id = "00000000-0000-4000-8000-000000000432";
const image = "00000000-0000-4000-8000-000000000301";
const categories = [{ id: "film", name: "Film projects" }, { id: "social", name: "Social media" }];
const post = { id, title: "A synthetic private film", slug: "a-synthetic-private-film", categoryId: "film", revision: 2, status: "draft",
  blocks: [{ type: "paragraph", text: "A private production diary." }] };
const pdf = { id, kind: "pdf", label: "Previous résumé — fixture", createdAt: "2026-11-14T01:01:00Z", size: 32800,
  placements: 0, locations: [], pending: false, blocked: null };

async function fixtures(page: Page) {
  await page.route("**/api/admin/publishing/categories", route => route.fulfill({ json: { categories, revision: 3 } }));
  await page.route("**/api/admin/publishing/resume", route => route.fulfill({ json: { hasResume: true } }));
  await page.route("**/api/admin/publishing/posts", route => route.fulfill({ json: { posts: [post], mediaCleanupPending: false } }));
  await page.route(`**/api/admin/publishing/posts/${id}`, route => route.fulfill({ json: post }));
  await page.route("**/api/admin/publishing/uploads?*", route => route.fulfill({ json: { items: [pdf], more: false } }));
  await page.route(`**/api/admin/publishing/uploads/${id}?*`, route => route.fulfill({ json: pdf }));
  await page.route("**/api/admin/publishing/media?*", route => route.fulfill({ json: { items: [{
    id: image, kind: "image", label: "On-set still — synthetic fixture", alt: "Camera on set", visibility: { draft: true },
    usedIn: [], usageCount: 1,
  }], nextOffset: null, limit: 12 } }));
  await page.route(`**/api/admin/publishing/images/${image}`, route => route.fulfill({
    contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="180"><path fill="#aaa" d="M0 0h300v180H0z"/></svg>',
  }));
}
async function signIn(page: Page) {
  await page.goto("/admin");
  await page.getByLabel("Email", { exact: true }).fill("anya@example.test");
  await page.getByLabel("Password", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator("#portfolio-editor")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Biography", exact: true })).toBeVisible();
}
test.beforeEach(async ({ context, request }) => {
  await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
  await request.post("http://127.0.0.1:54329/__reset", { data: {} });
});

test("matched adoption captures of actual login, publishing, picker and removal controls", async ({ page }) => {
  test.skip(!process.env.ANYA_ADOPTION_PHASE, "Opt-in local matched visual evidence.");
  test.setTimeout(120_000);
  const phase = process.env.ANYA_ADOPTION_PHASE!;
  await mkdir(`${evidence}/${phase}`, { recursive: true });
  const measurements: unknown[] = [];
  await fixtures(page);
  const capture = async (name: string) => {
    await page.evaluate(async () => { await document.fonts.ready; window.scrollTo(0, 0); });
    await page.screenshot({ path: `${evidence}/${phase}/${name}.png`, fullPage: true,
      style: "astro-dev-toolbar {display:none!important}" });
    const shell = page.locator(".cms-masthead");
    if (await shell.count()) await shell.screenshot({ path: `${evidence}/${phase}/${name}-shell.png` });
    measurements.push({ name, ...(await page.evaluate(() => ({
      width: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth,
      controls: [...document.querySelectorAll<HTMLElement>(".cms-action, .publishing-button, .cms-field")].map(node => ({
        id: node.id, name: node.textContent?.trim(), width: node.getBoundingClientRect().width, height: node.getBoundingClientRect().height,
        font: getComputedStyle(node).font, display: getComputedStyle(node).display,
      })),
    }))) });
  };
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/admin");
    await capture(`login-${width}`);
  }
  await signIn(page);
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto("/admin/posts");
    await expect(page.locator("#post-list")).toContainText(post.title);
    await capture(`posts-${width}`);
  }
  await page.goto(`/admin/posts/${id}`);
  await expect(page.getByRole("textbox", { name: "Project body" })).toBeVisible();
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await page.locator("#block-image").click();
    await page.locator("#media-browse").click();
    await expect(page.getByRole("button", { name: /Choose image:/ })).toBeVisible();
    await capture(`picker-${width}`);
    await page.locator("#media-upload-cancel").click();
  }
  await page.setViewportSize({ width: 390, height: 1000 });
  await page.evaluate(() => scrollTo(0, 0));
  await page.getByRole("button", { name: "Account", exact: true }).focus();
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByLabel("Appearance", { exact: true }).selectOption("dark");
  await page.locator(".cms-toggle").click();
  await page.locator("#block-image").click(); await page.locator("#media-browse").click();
  await expect(page.getByRole("button", { name: /Choose image:/ })).toBeVisible();
  await capture("picker-dark-390");
  await page.locator("#media-upload-cancel").click();
  await page.goto("/admin/media");
  await page.getByRole("button", { name: /Inspect Previous/ }).click();
  await expect(page.locator("#upload-remove")).toBeVisible();
  await capture("media-inspect-dark-390");
  await page.locator("#upload-remove").click();
  await capture("media-confirm-dark-390");
  await page.keyboard.press("Escape");
  await page.goto("/?variant=a");
  await expect(page.locator(".cms")).toHaveCount(0);
  await capture("public-390");
  await writeFile(`${evidence}/${phase}/measurements.json`, JSON.stringify(measurements, null, 2));
});

test("native adopted actions and field labels preserve hidden and destructive contracts", async ({ page }) => {
  await fixtures(page); await signIn(page);
  for (const control of ["publish", "add-link", "remove-link", "undo", "redo", "resume-upload", "category-add", "category-save", "category-reload"]) {
    await expect(page.locator(`#${control}`)).toHaveClass(/cms-action/);
  }
  await expect(page.getByLabel("Category 1", { exact: true }).locator("..")).toHaveClass(/cms-field/);
  for (const name of ["Contact paragraph", "Contact email", "LinkedIn URL", "Placement label 1 (optional)", "Featured project 1"]) {
    expect(await page.getByLabel(name, { exact: true }).evaluate(node => !!node.closest(".cms-field"))).toBe(true);
  }
  await page.goto("/admin/posts");
  await expect(page.locator("#new-post-submit")).toHaveClass(/cms-action/);
  await expect(page.locator("#new-post-title")).toHaveAttribute("maxlength", "200");
  await expect(page.locator("#new-post-category")).toHaveJSProperty("required", true);
  await page.getByText("Title", { exact: true }).click();
  await expect(page.locator("#new-post-title")).toBeFocused();
  expect(await page.locator("#posts-retry").evaluate(node => node.getBoundingClientRect().height)).toBe(0);
  await expect(page.locator("#posts-retry")).toBeHidden();
  await page.getByRole("button", { name: `Delete “${post.title}”`, exact: true }).click();
  await expect(page.locator("#delete-confirm")).toHaveAttribute("data-tone", "danger");
  await page.keyboard.press("Escape");
  await page.goto(`/admin/posts/${id}`);
  await expect(page.getByRole("textbox", { name: "Project body" })).toBeVisible();
  for (const control of ["post-save", "post-publish", "post-unpublish", "post-delete-confirm", "post-delete", "post-download",
    "post-publish-confirm", "post-delete-cancel", "history-more", "post-retry", "block-paragraph", "block-heading", "block-image",
    "block-video", "block-link", "block-undo", "block-redo", "post-link-remove", "post-link-cancel", "block-up", "block-down",
    "block-remove", "media-replace", "preview-desktop", "preview-mobile", "media-browse", "media-upload-start", "media-upload-cancel"]) {
    await expect(page.locator(`#${control}`)).toHaveClass(/cms-action/);
  }
  await expect(page.locator("#post-delete-confirm")).toHaveAttribute("data-tone", "danger");
  await expect(page.locator(".publishing-button, .publishing-field, .publishing-primary")).toHaveCount(0);
  await page.locator("#post-publish").click();
  await expect(page.locator('#post-publish-review form[method="dialog"] button')).toHaveAttribute("type", "submit");
  await page.keyboard.press("Escape");
  await page.goto("/admin/media");
  await page.getByRole("button", { name: /Inspect Previous/ }).click();
  expect(await page.locator("#upload-confirm").evaluate(node => node.getBoundingClientRect().height)).toBe(0);
  expect(await page.locator("#upload-confirm").evaluate(node => { node.focus(); return node === document.activeElement; })).toBe(false);
  await page.locator("#upload-remove").click();
  await expect(page.locator("#upload-confirm")).toHaveAttribute("data-tone", "danger");
  await page.keyboard.press("Escape");
});

for (const surface of ["homepage", "post"] as const) {
  test(`${surface} pending geometry reserves native action labels and blocks duplicate writes`, async ({ page }) => {
    await fixtures(page); await signIn(page);
    const phase = process.env.ANYA_ADOPTION_PHASE || "supplemental";
    await mkdir(`${evidence}/${phase}`, { recursive: true });
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    let writes = 0;
    if (surface === "post") {
      await page.goto(`/admin/posts/${id}`);
      await expect(page.getByRole("textbox", { name: "Project body" })).toBeVisible();
      await page.route(`**/api/admin/publishing/posts/${id}`, async route => {
        if (route.request().method() !== "PUT") return route.fulfill({ json: post });
        writes++; await gate;
        return route.fulfill({ json: { ...post, ...route.request().postDataJSON(), revision: 3 } });
      });
      await page.locator("#post-title").fill("Private pending fixture");
    } else {
      await page.route("**/api/admin/homepage", async route => {
        const input = route.request().postDataJSON();
        if (input.action === "save") return route.continue();
        expect(input).toEqual({ action: "publish", revision: 1, publishedRevision: 0, catalogueRevision: "0" });
        writes++; await gate;
        return route.continue();
      });
      await page.locator("#contact-email").fill("editor@example.test");
      await page.locator("#publish").click();
      await expect(page.getByRole("dialog", { name: "Review homepage changes" })).toBeVisible();
    }
    const target = page.locator(surface === "post" ? "#post-save" : "#homepage-publish-confirm");
    await expect(target).toBeEnabled();
    const neighbour = page.locator(surface === "post" ? "#post-publish" : "#homepage-publish-confirm");
    const before = await neighbour.boundingBox();
    await target.click(); await expect.poll(() => writes).toBe(1);
    const pending = await neighbour.boundingBox();
    await target.dispatchEvent("click");
    await page.screenshot({ path: `${evidence}/${phase}/pending-${surface}.png`,
      style: "astro-dev-toolbar {display:none!important}" });
    await writeFile(`${evidence}/${phase}/pending-${surface}.json`, JSON.stringify({ before, pending, writes }, null, 2));
    release();
    await expect(page.locator(surface === "post" ? "#post-state" : "#editor-status")).toContainText(surface === "post" ? "Saved" : "Published.");
    expect(writes).toBe(1);
    expect(Math.abs(pending!.width - before!.width)).toBeLessThanOrEqual(1);
    expect(Math.abs(pending!.height - before!.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(pending!.x - before!.x)).toBeLessThanOrEqual(1);
  });
}

test("native action appearance, density, keyboard cancellation and route remount remain scoped", async ({ page }) => {
  await fixtures(page); await signIn(page);
  await page.goto(`/admin/posts/${id}`);
  await expect(page.getByRole("textbox", { name: "Project body" })).toBeVisible();
  const action = page.locator("#block-image"), root = page.locator(".cms");
  await expect(action).toHaveCSS("font-size", "12px");
  await expect(action).toHaveCSS("text-transform", "uppercase");
  for (const [density, height] of [["compact", 32], ["default", 44], ["comfortable", 48]] as const) {
    await root.evaluate((node, density) => node.setAttribute("data-cms-density", density), density);
    await expect(action).toHaveCSS("min-height", `${height}px`);
  }
  await root.evaluate(node => node.removeAttribute("data-cms-density"));
  await page.locator(".cms-toggle").focus(); await page.locator(".cms-toggle").click();
  await page.getByLabel("Appearance", { exact: true }).selectOption("system");
  await page.keyboard.press("Escape");
  for (const scheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    await expect(root).toHaveCSS("color", scheme === "dark" ? "rgb(235, 235, 235)" : "rgb(0, 0, 0)");
  }
  await page.emulateMedia({ forcedColors: "active" });
  await action.focus(); await expect(action).toHaveCSS("outline-style", "solid");
  await page.emulateMedia({ forcedColors: "none" });
  let reads = 0;
  page.on("request", request => { if (request.url().includes("/publishing/media?")) reads++; });
  for (let mount = 1; mount <= 2; mount++) {
    await page.locator("#block-image").click(); await page.locator("#media-browse").click();
    await expect(page.getByRole("button", { name: /Choose image:/ })).toBeVisible();
    expect(reads).toBe(mount);
    await page.locator("#media-upload-cancel").focus(); await page.keyboard.press("Space");
    await expect(page.locator("#media-library")).toBeHidden();
    await expect(page.getByRole("textbox", { name: "Project body" })).toBeFocused();
    if (mount === 1) {
      await page.goto("/admin/posts"); await page.goto(`/admin/posts/${id}`);
      await expect(page.getByRole("textbox", { name: "Project body" })).toBeVisible();
    }
  }
  expect(await page.locator("[data-cms-workspace]").count()).toBe(1);
});
