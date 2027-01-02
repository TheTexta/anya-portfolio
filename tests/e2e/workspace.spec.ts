import { test, expect, type Page } from "@playwright/test";

const id = "00000000-0000-4000-8000-000000000432";
const api = `/api/admin/publishing/posts/${id}`;
const backend = "http://127.0.0.1:54329";

async function signIn(page: Page) {
  await page.goto("/admin");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to editor", exact: true })).toBeFocused();
  await page.getByLabel("Email", { exact: true }).fill("anya@example.test");
  await page.getByLabel("Password", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Workspace" }).getByRole("link", { name: "Homepage", exact: true })).toBeVisible();
}

async function editor(page: Page) {
  const draft = {
    id, title: "Production diary", slug: "production-diary", categoryId: "film", revision: 2, status: "draft",
    blocks: [{ type: "paragraph", text: "Opening" }, { type: "heading", text: "Credits" }],
  };
  await page.route("**/api/admin/publishing/categories", route => route.fulfill({ json: {
    categories: [{ id: "film", name: "Film projects" }], revision: 0,
  } }));
  await page.route("**/api/admin/publishing/publication-impact?*", route => route.fulfill({ json: {
    biography: [], placements: [], categoryName: "Film projects", review: { publishedRevision: 0, catalogueRevision: "0" },
  } }));
  await page.route(`**${api}`, route => {
    if (route.request().method() === "PUT") Object.assign(draft, route.request().postDataJSON(), { revision: draft.revision + 1 });
    return route.fulfill({ json: draft });
  });
  await signIn(page);
  await page.goto(`/admin/posts/${id}`);
  await expect(page.getByRole("textbox", { name: "Project body" })).toBeVisible();
  return draft;
}

test.beforeEach(async ({ context, request }) => {
  await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
  await request.post(`${backend}/__reset`, { data: {} });
});

test("shared admin shell themes persist across navigation without changing public styling", async ({ page }, info) => {
  await page.goto("/admin");
  await expect(page.locator(".admin-login p")).toHaveText(["For access or a password reset, contact the site owner."]);
  const appearance = page.getByLabel("Appearance", { exact: true });
  const account = page.locator(".cms-toggle");
  await expect(account).toHaveAccessibleName("Account");
  await expect(appearance).toBeHidden();
  await account.click();
  await expect(account).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".cms-account").getByRole("link", { name: "View site", exact: true })).toBeVisible();
  await appearance.selectOption("dark");
  await expect(page.locator("[data-cms-workspace]")).toHaveAttribute("data-cms-theme", "dark");
  await page.screenshot({ path: info.outputPath("login-dark-desktop.png"), fullPage: true });
  await signIn(page);
  await expect(page.locator("[data-cms-workspace]")).toHaveAttribute("data-cms-theme", "dark");
  await expect(page.getByRole("navigation", { name: "Workspace" }).getByRole("link", { name: "Homepage" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "Homepage", exact: true })).toHaveCSS("font-size", "28px");
  expect(await page.locator("[data-cms-workspace]").evaluate(el => getComputedStyle(el).fontFamily)).toContain("CMS Text");
  expect(await page.locator("#paragraph-input").evaluate(el => getComputedStyle(el).color)).toBe("rgb(235, 235, 235)");
  expect(await page.getByLabel("Placement label 1 (optional)", { exact: true }).evaluate(el => getComputedStyle(el).borderTopColor)).toBe("rgb(235, 235, 235)");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: info.outputPath("homepage-dark-mobile.png"), fullPage: true, style: "astro-dev-toolbar {display:none!important}" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.locator(".cms-brand").evaluate(el => el.getBoundingClientRect().left)).toBe(16);
  await account.click();
  await appearance.selectOption("light");
  await page.reload();
  await expect(appearance).toBeHidden();
  await account.click();
  await expect(appearance).toHaveValue("light");
  await appearance.selectOption("system");
  await page.emulateMedia({ colorScheme: "dark" });
  expect(await page.locator("[data-cms-workspace]").evaluate(el => getComputedStyle(el).colorScheme)).toBe("light dark");
  await account.click();
  await expect(appearance).toBeHidden();
  await page.setViewportSize({ width: 320, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const posts = page.getByRole("navigation", { name: "Workspace" }).getByRole("link", { name: "Projects" });
  await posts.click();
  await expect(posts).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toHaveCSS("height", "1px");
  await page.goto("/");
  await expect(page.locator("[data-cms-workspace]")).toHaveCount(0);
  expect(await page.locator("body").evaluate(el => getComputedStyle(el).fontFamily)).not.toContain("CMS Text");
});

test("shadow mode keeps legacy grants during RPC failure and never grants an unrelated account", async ({ page, request }) => {
  await request.post(`${backend}/__state`, { data: { sharedMembership: null } });
  await signIn(page);
  expect((await (await request.post(`${backend}/__state`, { data: {} })).json()).sharedChecks).toBeGreaterThan(0);
  await expect(page.locator("[data-cms-workspace]")).toHaveAttribute("data-cms-measured", "");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await request.post(`${backend}/__state`, { data: { sharedMembership: true } });
  await page.getByLabel("Email", { exact: true }).fill("other@example.test");
  await page.getByLabel("Password", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("could not access");
  expect((await page.request.post("/api/admin/content", { headers: { Origin: "http://127.0.0.1:4322" }, data: {} })).status()).toBe(401);
  expect((await page.request.get(`${api}/history?revision=1`)).status()).toBe(401);
  expect((await page.request.get("/api/admin/publishing/publication-impact")).status()).toBe(401);
});

test("block navigation, reordering and private device previews precede explicit publishing review", async ({ page }, info) => {
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  const draft = await editor(page);
  let publications = 0;
  await page.route(`**${api}/publish`, route => {
    publications++; draft.status = "published"; draft.revision++;
    return route.fulfill({ json: draft });
  });
  await page.getByLabel("Go to block", { exact: true }).selectOption({ label: "2. heading — Credits" });
  await expect(page.locator("#block-current")).toHaveText("Block 2: heading");
  await page.getByRole("button", { name: "Move up", exact: true }).click();
  await expect(page.locator("#post-body .bn-block-content").first()).toHaveText("Credits");
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.locator("#post-preview")).toContainText("Private preview · includes unsaved edits");
  await expect(page.frameLocator("#post-preview iframe").locator("article > h2")).toHaveText("Credits");
  await page.getByRole("button", { name: "Mobile", exact: true }).click();
  await expect(page.locator("#post-preview iframe")).toHaveCSS("width", "390px");
  await page.screenshot({ path: info.outputPath("private-mobile-preview.png"), fullPage: true });
  await page.getByRole("button", { name: "Back to writing", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByLabel("Appearance", { exact: true }).selectOption("dark");
  await page.locator(".cms-toggle").click();
  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath("post-dark-mobile.png"), style: "astro-dev-toolbar {display:none!important}" });
  await page.locator("#block-controls").screenshot({ path: info.outputPath("block-controls-dark-mobile.png") });
  await page.locator("#post-publish").click();
  await expect(page.getByRole("dialog", { name: "Review before publishing" })).toBeVisible();
  await expect(page.locator("#publish-review-note")).toHaveText("Publishing saves this draft and makes the project, images and films public.");
  await expect(page.locator("#publish-review-summary")).toContainText("2 blocks in reading order");
  await expect(page.locator("#publish-review-summary")).toContainText("Public address: /work/production-diary");
  await page.screenshot({ path: info.outputPath("publish-review-dark-mobile.png"), fullPage: true, style: "astro-dev-toolbar {display:none!important}" });
  expect(publications).toBe(0);
  await page.getByRole("button", { name: "Keep editing", exact: true }).click();
  expect(publications).toBe(0);
  await page.locator("#post-publish").click();
  await page.getByRole("button", { name: "Publish now", exact: true }).click();
  await expect(page.locator("#post-state")).toHaveText("Published · Saved");
  expect(publications).toBe(1);
  expect(draft.blocks.map(block => block.text)).toEqual(["Credits", "Opening"]);
  expect(errors).toEqual([]);
});

test("a review save conflict does not publish and offers a local recovery copy", async ({ page }) => {
  await editor(page);
  let publications = 0;
  await page.route(`**${api}`, route => route.request().method() === "PUT"
    ? route.fulfill({ status: 409, json: { error: "Draft changed elsewhere." } }) : route.fallback());
  await page.route(`**${api}/publish`, route => { publications++; return route.fulfill({ status: 500 }); });
  await page.locator("#post-title").fill("My unsaved edit");
  await page.locator("#post-publish").click();
  await page.locator("#post-publish-confirm").click();
  await expect(page.locator("#post-recovery")).toBeVisible();
  await expect(page.locator("#post-title")).toHaveValue("My unsaved edit");
  await expect(page.locator("#post-publish")).toBeDisabled();
  expect(publications).toBe(0);
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download local draft", exact: true }).click();
  expect((await downloaded).suggestedFilename()).toBe("anya-local-draft.json");
  await expect(page.getByRole("link", { name: "Open latest draft", exact: false })).toHaveAttribute("target", "_blank");
});

test("closing publication review during a slow save keeps the save private", async ({ page }) => {
  const draft = await editor(page);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let saves = 0, publications = 0;
  await page.route(`**${api}`, async route => {
    if (route.request().method() !== "PUT") return route.fallback();
    saves++; await gate;
    Object.assign(draft, route.request().postDataJSON(), { revision: draft.revision + 1 });
    return route.fulfill({ json: draft });
  });
  await page.route(`**${api}/publish`, route => { publications++; return route.fulfill({ status: 500 }); });
  await page.locator("#post-title").fill("Private only");
  await page.locator("#post-publish").click();
  await page.locator("#post-publish-confirm").click();
  await expect.poll(() => saves).toBe(1);
  await page.getByRole("button", { name: "Keep editing", exact: true }).click();
  release();
  await expect(page.locator("#post-state")).toHaveText("Draft · Saved");
  expect(publications).toBe(0);
  expect(draft.title).toBe("Private only");
});

test("revision comparison shows historical and current content without publishing or overwriting unsaved edits", async ({ page }, info) => {
  await editor(page);
  let restores = 0;
  await page.route(`**${api}/history*`, route => {
    const source = new URL(route.request().url()).searchParams.get("revision");
    return route.fulfill({ json: source ? {
      title: "Earlier production diary", categoryId: "film", revision: 1,
      blocks: [{ type: "paragraph", text: "<script>plain text</script>" }],
    } : { versions: [{ revision: 1, title: "Earlier production diary", savedAt: "2026-12-12T10:00:00Z" }], nextBefore: null } });
  });
  await page.route(`**${api}/restore`, route => { restores++; return route.fulfill({ status: 500 }); });
  await page.locator("#post-title").fill("Unsaved current title");
  await page.getByRole("button", { name: "History", exact: true }).click();
  await page.getByRole("button", { name: "Compare revision 1", exact: true }).click();
  await expect(page.locator("#history-source")).toContainText("Earlier production diary");
  await expect(page.locator("#history-source")).toContainText("<script>plain text</script>");
  await expect(page.locator("#history-source script")).toHaveCount(0);
  await expect(page.locator("#history-current")).toContainText("Unsaved current title");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("revision-comparison-mobile.png"), fullPage: true, style: "astro-dev-toolbar {display:none!important}" });
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Restore revision 1", exact: true }).click();
  await expect(page.locator("#history-status")).toContainText("save your current edits");
  expect(restores).toBe(0);
});
