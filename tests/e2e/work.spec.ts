import { test, expect } from "@playwright/test";

test("the desktop index reveals a post and restores the selected title on return", async ({ page }) => {
  await page.goto("/");
  const menu = page.getByRole("navigation", { name: "Projects" });
  const category = menu.getByText("Film projects", {exact: true});
  await category.hover();
  expect(await category.evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe("none");
  const title = menu.getByRole("link", {name: "Screen test"});
  await expect(title).toBeVisible();
  await title.click();
  await expect(page).toHaveURL(/\/work\/screen-test$/);
  await expect(page.getByRole("heading", {level: 1})).toHaveText("Screen test");
  await expect(page.getByRole("heading", {level: 2})).toHaveText("Production notes");
  await expect(page.getByRole("link", { name: "credits", exact: true })).toHaveAttribute("href", "https://example.test/credits");
  await page.getByRole("link", {name: "Back to projects"}).click();
  await expect(title).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(title).toBeHidden();
  await expect(category).toBeFocused();
  await expect(page.getByRole("link", { name: "resume", exact: true })).toHaveAttribute("href", "/resume");
});

test("phone visitors can browse using disclosure taps without hover", async ({ page }) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto("/");
  const menu = page.getByRole("navigation", {name:"Projects"});
  for (const name of ["Film projects", "Social media", "TVM Productions"]) {
    await expect(menu.getByText(name, {exact:true})).toBeInViewport();
  }
  await menu.getByText("Film projects", {exact:true}).click();
  await expect(menu.getByRole("link", {name:"Screen test"})).toBeVisible();
  await menu.getByText("Social media", {exact:true}).click();
  await expect(menu.getByRole("link", {name:"Screen test"})).toBeHidden();
  await expect(menu.getByText("Social media", {exact:true})).toHaveAttribute("aria-expanded", "true");
  await expect(menu.getByText("No published projects yet.", {exact:true}).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu.getByText("Social media", {exact:true})).toBeFocused();
  const resume = page.getByRole("link", {name:"resume", exact:true});
  const box = await resume.boundingBox();
  expect(box!.x + box!.width).toBeGreaterThan(360);
  expect(box!.y + box!.height).toBeGreaterThan(815);
  await resume.click();
  await expect(page.getByText("A résumé hasn’t been published yet.", {exact:true})).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("unpublished post slugs return a real 404", async ({page}) => {
  const response = await page.goto("/work/unpublished-film");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", {name:"Project not found"})).toBeVisible();
});

test("category disclosures animate without arrow markers and honor reduced motion", async ({page}) => {
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.goto("/");
  const label = page.getByText("Film projects", {exact:true});
  await expect(label).toHaveAttribute("aria-expanded", "false");
  expect(await label.evaluate((summary) => {
    (summary as HTMLElement).click();
    return { marker: getComputedStyle(summary).listStyleType, animating: !!summary.nextElementSibling?.getAnimations().length };
  })).toEqual({marker:"none", animating:true});
  // Switch preference mid-transition; the panel must end at its natural size.
  await page.emulateMedia({reducedMotion:"reduce"});
  await expect.poll(() => label.evaluate((summary) => summary.nextElementSibling?.getAnimations().length)).toBe(0);
  await label.focus();
  await page.keyboard.press("Enter");
  expect(await label.evaluate((summary) => (summary.parentElement as HTMLDetailsElement).open)).toBe(false);
});

test("the post editor previews the ordered draft and publishes only on request", async ({page}) => {
  await page.goto("/admin");
  await page.getByLabel("Email", {exact:true}).fill("anya@example.test");
  await page.getByLabel("Password", {exact:true}).fill("test-password");
  await page.getByRole("button", {name:"Sign in", exact:true}).click();
  await expect(page.getByRole("heading", {name:"Portfolio editor"})).toBeVisible();
  const id = "00000000-0000-4000-8000-000000000321";
  const draft = {id, title:"Work in progress", slug:"work-in-progress", revision:0, status:"draft",
    categoryId:"00000000-0000-4000-8000-000000000101", blocks:[{type:"paragraph", text:"A film in progress."}]};
  let liveTitle: string | null = null;
  await page.route(`**/api/admin/publishing/posts/${id}`, (route) => {
    if (route.request().method() === "PUT") {
      const data = route.request().postDataJSON();
      expect(data.revision).toBe(draft.revision);
      Object.assign(draft, data, {revision:draft.revision + 1});
    }
    return route.fulfill({json:draft});
  });
  await page.route(`**/api/admin/publishing/posts/${id}/publish`, (route) => {
    expect(route.request().postDataJSON().revision).toBe(draft.revision);
    liveTitle = draft.title;
    return route.fulfill({json:{...draft, revision:++draft.revision, status:"published"}});
  });
  await page.goto(`/admin/posts/${id}`);
  await expect(page.getByRole("textbox", {name:"Post body"})).toContainText("A film in progress.");
  await page.getByLabel("Title", {exact:true}).fill("First cut");
  await page.getByRole("button", {name:"Add heading", exact:true}).click();
  await page.keyboard.type("Film credits");
  await page.getByRole("button", {name:"Preview", exact:true}).click();
  await expect(page.locator("#post-preview-body h2")).toHaveText("Film credits");
  await page.getByRole("button", {name:"Save draft", exact:true}).click();
  await expect.poll(() => draft.blocks).toEqual([{type:"paragraph",text:"A film in progress."}, {type:"heading",text:"Film credits"}]);
  expect(liveTitle).toBeNull();
  await page.getByRole("button", {name:"Publish", exact:true}).click();
  await expect.poll(() => liveTitle).toBe("First cut");
});

test("private blog operations require Anya's session and same-origin writes", async ({request}) => {
  const endpoint = "/api/admin/publishing/posts";
  expect((await request.get(endpoint)).status()).toBe(401);
  expect((await request.post(endpoint, {headers:{Origin:"http://127.0.0.1:4322"}, data:{}})).status()).toBe(401);
  expect((await request.post(endpoint, {headers:{Origin:"https://another.example"}, data:{}})).status()).toBe(403);
});
