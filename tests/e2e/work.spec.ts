import { test, expect } from "@playwright/test";

test("the desktop index reveals a post and restores the selected title on return", async ({ page }) => {
  await page.goto("/");
  const menu = page.getByRole("navigation", { name: "Projects", exact:true });
  const trigger = menu.locator("summary");
  const category = menu.getByText("Film projects", {exact: true});
  const hero = await page.locator(".artwork").boundingBox();
  await expect(category).toBeHidden();
  await trigger.hover();
  await expect(menu.getByRole("heading")).toHaveCount(3);
  await expect(menu.getByRole("link").last()).toBeVisible();
  expect(await page.locator(".artwork").boundingBox()).toEqual(hero);
  await category.hover();
  expect(await category.evaluate((el) => getComputedStyle(el).textDecorationLine)).toBe("none");
  const title = menu.getByRole("link", {name: "Screen test"});
  await expect(title).toBeVisible();
  await title.click();
  await expect(page).toHaveURL(/\/work\/screen-test$/);
  await expect(page.getByRole("heading", {level: 1})).toHaveText("Screen test");
  await expect(page.getByRole("heading", {level: 2})).toHaveText("Production notes");
  await expect(page.getByRole("link", { name: "credits", exact: true })).toHaveAttribute("href", "https://example.test/credits");
  const header = page.getByRole("banner");
  await expect(header.getByRole("link", {name:"Contact"})).toBeVisible();
  await expect(header.getByRole("link", {name: "Anya Kasuri"})).toHaveAttribute("href", "/");
  await expect(category).toBeHidden();
  await expect(page.getByRole("link", { name: "Back to projects" })).toHaveCount(0);
  await page.goBack();
  await expect(title).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(title).toBeHidden();
  await expect(trigger).toBeFocused();
});

for (const [section, scope] of [["biography", ".biography"], ["Selected work", "#selected-works"]]) {
  test(`INTERACT-004: Back restores the ${section} project link and its scroll position`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const link = page.locator(`${scope} a[href="/work/screen-test"]`);
    await link.evaluate(element => scrollBy(0, element.getBoundingClientRect().top - 150));
    await expect(link).toBeInViewport();
    const position = await page.evaluate(() => scrollY);
    // Follow the native link without giving it focus, as some browsers do on click.
    await link.evaluate((element: HTMLAnchorElement) => element.click());
    await expect(page).toHaveURL("/work/screen-test");
    await page.goBack();
    await expect(link).toBeFocused();
    await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(position, 0);
    await expect(page.locator('header details[open]')).toHaveCount(0);
  });
}

test("the mobile work index reveals every category and returns to the selected project", async ({ page }) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto("/");
  const toggle = page.locator("#mobile-work summary");
  const menu = page.getByRole("navigation", {name:"Projects", exact:true});
  const contact = page.locator("#mobile-work").getByRole("link", {name:"Contact", exact:true});
  await expect(page.locator("header .contact")).toBeVisible();
  await expect(menu).toBeHidden();
  await expect(contact).toBeHidden();
  const closedToggle = await toggle.boundingBox();
  const archive = page.getByRole("navigation", {name:"All projects"});
  const directoryLayout = (nav: Element) => {
    const top = nav.querySelector("section")!.getBoundingClientRect().top;
    return [...nav.querySelectorAll("section :is(h2, h3, a)")].map(item => {
      const {x, y, width, height} = item.getBoundingClientRect();
      return {x, y:y - top, width, height, font:getComputedStyle(item).font};
    });
  };
  await page.evaluate(() => document.fonts.ready);
  const archiveLayout = await archive.evaluate(directoryLayout);
  await toggle.click();
  for (const name of ["Film projects", "Social media", "TVM Productions"]) {
    await expect(menu.getByRole("heading", {name, exact:true})).toBeInViewport();
  }
  const title = menu.getByRole("link", {name:"Screen test"});
  expect(await toggle.boundingBox()).toEqual(closedToggle);
  expect(await page.locator(".menu-close").boundingBox()).toEqual({x:334,y:0,width:56,height:56});
  await expect(page.locator("header .contact")).toHaveJSProperty("inert", true);
  expect(await menu.evaluate(directoryLayout)).toEqual(archiveLayout);
  await title.click();
  await expect(page.getByRole("main").getByRole("heading", {level: 1})).toHaveText("Screen test");
  await page.goBack();
  await expect(title).toBeFocused();
  await contact.click({trial:true});
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await expect(menu).toBeHidden();
  await expect(contact).toBeHidden();
  await toggle.click();
  await contact.click();
  await expect(page.locator("#contact").getByRole("paragraph")).toBeInViewport();
  await expect(page.locator('#contact a[href="/resume"]')).toHaveCount(0);
  await page.goto("/resume");
  await expect(page.getByText("A résumé hasn’t been published yet.", {exact:true})).toBeVisible();
});

test("the mobile sheet reverses mid-flight and switches instantly with reduced motion", async ({ page }) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto("/");
  const toggle = page.locator("#mobile-work summary");
  await toggle.focus();
  // Pause in the opening click itself: a slow runner can otherwise finish the
  // 320 ms wipe before the next Playwright command gets a chance to inspect it.
  await toggle.evaluate(summary => summary.addEventListener("click", () => {
    for (const track of summary.closest("header")!.getAnimations()) {
      track.pause();
    }
  }, { once: true }));
  await page.keyboard.press("Enter");
  // Freeze the sheet partway through the wipe before reversing it.
  const halfway = await toggle.evaluate((summary) => {
    const menu = summary.parentElement!;
    const tracks = menu.closest("header")!.getAnimations();
    for (const track of tracks) track.currentTime = Number(track.effect!.getTiming().duration) / 2;
    const heading = menu.querySelector("h2")!;
    const contact = menu.querySelector('a[href$="#contact"]')!;
    function revealed(element: Element) {
      const r = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }
    const headingY = heading.getBoundingClientRect().y;
    const headingRevealed = revealed(heading);
    const contactRevealed = revealed(contact);
    const playingForward = tracks.length > 0 && tracks.every(track => track.playbackRate === 1);
    (summary as HTMLElement).click();
    const playingBackward = tracks.every(track => track.playbackRate === -1);
    for (const track of tracks) track.play();
    return {playingForward, playingBackward, headingY, headingRevealed, contactRevealed};
  });
  expect(halfway.playingForward).toBe(true);
  expect(halfway.playingBackward).toBe(true);
  expect(halfway.headingRevealed).toBe(true);
  expect(halfway.contactRevealed).toBe(false);
  await expect(page.locator("#mobile-work")).not.toHaveAttribute("open", "");
  await expect(page.locator("#mobile-work")).not.toHaveAttribute("data-transitioning", "");
  await page.emulateMedia({reducedMotion:"reduce"});
  await toggle.click();
  const sheet = page.locator("#mobile-work .sheet");
  const heading = sheet.getByRole("heading", {name:"Film Projects"});
  await expect(sheet).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await expect(page.locator("main")).toHaveJSProperty("inert", true);
  await expect(heading).toHaveCSS("color", "rgb(0, 0, 0)");
  await expect(toggle.locator(".menu-close")).toBeVisible();
  await expect(toggle).toHaveAccessibleName("Projects");
  expect((await heading.boundingBox())!.y).toBeCloseTo(halfway.headingY);
  expect(await sheet.evaluate(el => el.closest("header")!.getAnimations({subtree:true}).length)).toBe(0);
  await page.setViewportSize({width: 1440, height: 1000});
  await expect(page.locator("main")).toHaveJSProperty("inert", false);
  await expect(page.locator("#work-index")).toBeVisible();
});

test("the mobile index opens and follows project links without JavaScript", async ({ browser, baseURL }) => {
  const page = await browser.newPage({baseURL, javaScriptEnabled:false, viewport:{width:390, height:844}});
  try {
    await page.goto("/");
    await page.locator("#mobile-work summary").click();
    const menu = page.getByRole("navigation", {name:"Projects", exact:true});
    await expect(menu.getByRole("heading")).toHaveCount(3);
    await menu.getByRole("link", {name:"Screen test"}).click();
    await expect(page).toHaveURL(/\/work\/screen-test$/);
  } finally { await page.close(); }
});

test("unpublished post slugs return a real 404", async ({page}) => {
  const response = await page.goto("/work/unpublished-film");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", {name:"Project not found"})).toBeVisible();
});

test("the desktop dropdown honors reduced motion, keyboard focus and pointer exit", async ({page}) => {
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.goto("/");
  const label = page.locator("#work-index summary");
  await expect(label).toHaveAttribute("aria-expanded", "false");
  const turn = await label.evaluate((summary) => {
    const angle = () => parseFloat(getComputedStyle(summary, "::after").rotate);
    const closed = angle();
    (summary as HTMLElement).click();
    const flip = summary.getAnimations({subtree:true}).find(animation =>
      animation instanceof CSSTransition && animation.transitionProperty === "--chevron-flip")!;
    flip.pause();
    flip.currentTime = Number(flip.effect!.getTiming().duration) / 2;
    return { closed, midway: angle(), marker: getComputedStyle(summary).listStyleType,
      animating: !!summary.closest("header")!.getAnimations().length };
  });
  expect(turn).toMatchObject({marker:"none", animating:true});
  expect(turn.midway).toBeLessThan(turn.closed);
  expect(turn.midway).toBeGreaterThan(turn.closed - 180);
  // Switch preference mid-transition; the panel must end at its natural size.
  await page.emulateMedia({reducedMotion:"reduce"});
  await expect.poll(() => label.evaluate((summary) => summary.closest("header")!.getAnimations().length)).toBe(0);
  const angle = () => label.evaluate(el => parseFloat(getComputedStyle(el, "::after").rotate));
  expect(await angle()).toBe(turn.closed - 180);
  await label.focus();
  await page.keyboard.press("Tab");
  await expect(page.locator("#work-index").getByRole("link").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(label).toBeFocused();
  expect(await angle()).toBe(turn.closed);
  await page.keyboard.press("Enter");
  await expect(label).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await page.mouse.click(990, 310);
  await label.hover();
  await page.mouse.move(1000, 120, {steps:20});
  await expect(label).toHaveAttribute("aria-expanded", "true");
  await page.mouse.move(990, 500);
  await expect(label).toHaveAttribute("aria-expanded", "false");
});

test("the post editor previews the ordered draft and publishes only on request", async ({page}) => {
  await page.goto("/admin");
  await page.getByLabel("Email", {exact:true}).fill("anya@example.test");
  await page.getByLabel("Password", {exact:true}).fill("test-password");
  await page.getByRole("button", {name:"Sign in", exact:true}).click();
  await expect(page.getByRole("navigation", {name:"Workspace"}).getByRole("link", {name:"Homepage", exact:true})).toBeVisible();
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
  await expect(page.getByRole("textbox", {name:"Project body"})).toContainText("A film in progress.");
  await page.getByLabel("Title", {exact:true}).fill("First cut");
  await page.getByRole("button", {name:"Add heading", exact:true}).click();
  await page.keyboard.type("Film credits");
  await page.getByRole("button", {name:"Preview", exact:true}).click();
  await expect(page.frameLocator("#post-preview iframe").locator("article > h2")).toHaveText("Film credits");
  await page.getByRole("button", {name:"Save draft", exact:true}).click();
  await expect.poll(() => draft.blocks).toEqual([{type:"paragraph",text:"A film in progress."}, {type:"heading",text:"Film credits"}]);
  expect(liveTitle).toBeNull();
  await page.getByRole("button", {name:"Publish", exact:true}).click();
  expect(liveTitle).toBeNull();
  await page.getByRole("button", {name:"Publish now", exact:true}).click();
  await expect.poll(() => liveTitle).toBe("First cut");
});

test("private blog operations require Anya's session and same-origin writes", async ({request}) => {
  const endpoint = "/api/admin/publishing/posts";
  expect((await request.get(endpoint)).status()).toBe(401);
  expect((await request.post(endpoint, {headers:{Origin:"http://127.0.0.1:4322"}, data:{}})).status()).toBe(401);
  expect((await request.post(endpoint, {headers:{Origin:"https://another.example"}, data:{}})).status()).toBe(403);
});
