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
  const header = page.getByRole("navigation", { name: "Portfolio" });
  await expect(header.getByText("Film projects", { exact: true })).toBeVisible();
  await expect(header.getByRole("link", {name: "Anya Kasuri"})).toHaveAttribute("href", "/");
  await expect(page.getByText("Film projects", { exact: true })).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Back to projects" })).toHaveCount(0);
  await page.goBack();
  await expect(title).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(title).toBeHidden();
  await expect(category).toBeFocused();
  await expect(page.getByRole("link", { name: "resume", exact: true })).toHaveAttribute("href", "/resume");
});

test("the mobile work index reveals every category and returns to the selected project", async ({ page }) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto("/");
  const toggle = page.locator("#mobile-work summary");
  const menu = page.getByRole("navigation", {name:"Projects"});
  const resume = page.getByRole("link", {name:"resume", exact:true});
  await expect(menu).toBeHidden();
  await expect(resume).toBeHidden();
  await toggle.click();
  for (const name of ["Film projects", "Social media", "TVM Productions"]) {
    await expect(menu.getByRole("heading", {name, exact:true})).toBeInViewport();
  }
  const title = menu.getByRole("link", {name:"Screen test"});
  await title.click();
  await expect(page.getByRole("navigation", { name: "Portfolio" }).getByText("Film projects", { exact: true })).toBeInViewport();
  await page.goBack();
  await expect(title).toBeFocused();
  await resume.click({trial:true});
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await expect(menu).toBeHidden();
  await expect(resume).toBeHidden();
  await toggle.click();
  await resume.click();
  await expect(page.getByText("A résumé hasn’t been published yet.", {exact:true})).toBeVisible();
});

test("the hamburger reverses mid-flight and the reduced-motion X meets at the dot", async ({ page }) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto("/");
  const toggle = page.locator("#mobile-work summary");
  await toggle.focus();
  // Pause in the opening click itself: a slow runner can otherwise finish the
  // 320 ms wipe before the next Playwright command gets a chance to inspect it.
  await toggle.evaluate(summary => summary.addEventListener("click", () => {
    for (const track of [...summary.parentElement!.getAnimations({subtree:true}), ...document.querySelector("main > p")!.getAnimations()]) {
      track.pause();
    }
  }, { once: true }));
  await page.keyboard.press("Enter");
  // Freeze the wipe, icon, and biography together before reversing them.
  const halfway = await toggle.evaluate((summary) => {
    const menu = summary.parentElement!;
    const tracks = [...menu.getAnimations({subtree:true}), ...document.querySelector("main > p")!.getAnimations()];
    for (const track of tracks) track.currentTime = 160;
    const heading = menu.querySelector("h2")!;
    const resume = menu.querySelector('a[href="/resume"]')!;
    function revealed(element: Element) {
      const r = element.getBoundingClientRect();
      return element.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }
    const headingY = heading.getBoundingClientRect().y;
    const headingRevealed = revealed(heading);
    const resumeRevealed = revealed(resume);
    const playingForward = tracks.length > 0 && tracks.every(track => track.playbackRate === 1);
    (summary as HTMLElement).click();
    const playingBackward = tracks.every(track => track.playbackRate === -1);
    for (const track of tracks) track.play();
    return {playingForward, playingBackward, headingY, headingRevealed, resumeRevealed};
  });
  expect(halfway.playingForward).toBe(true);
  expect(halfway.playingBackward).toBe(true);
  expect(halfway.headingRevealed).toBe(true);
  expect(halfway.resumeRevealed).toBe(false);
  await expect(page.locator("#mobile-work")).not.toHaveAttribute("open", "");
  await expect(page.locator("#mobile-work")).not.toHaveAttribute("data-transitioning", "");
  await page.emulateMedia({reducedMotion:"reduce"});
  await toggle.click();
  const heading = page.getByRole("heading", {name:"Film projects"});
  const sheet = page.locator("#mobile-work .sheet");
  await expect(sheet).toHaveCSS("backdrop-filter", /blur\(.+\) brightness\(.+\)/);
  expect(await sheet.evaluate(el => getComputedStyle(el, "::before").mixBlendMode)).toBe("screen");
  await expect(page.locator("main > p")).toHaveCSS("opacity", "0");
  await expect(heading).toHaveCSS("color", "rgb(255, 255, 255)");
  await expect(toggle.locator(".middle")).toHaveCSS("background-color", "rgb(255, 255, 255)");
  expect((await heading.boundingBox())!.y).toBeCloseTo(halfway.headingY);
  const geometry = await toggle.evaluate((summary) => {
    const bars = [...summary.querySelectorAll<HTMLElement>(".bars > span")];
    return {
      centers: bars.map((bar) => { const r = bar.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }),
      angles: bars.map((bar) => { const m = new DOMMatrix(getComputedStyle(bar).transform); return Math.round(Math.atan2(m.b, m.a) * 180 / Math.PI); }),
      middle: [bars[1]!.offsetWidth, bars[1]!.offsetHeight],
      dotClip: getComputedStyle(bars[1]!).clipPath,
      tracks: summary.parentElement!.getAnimations({subtree:true}).length,
    };
  });
  const [dotX, dotY] = geometry.centers[1]!;
  for (const [x, y] of geometry.centers) {
    expect(x).toBeCloseTo(dotX!, 4);
    expect(y).toBeCloseTo(dotY!, 4);
  }
  expect(geometry.angles).toEqual([45, 0, -45]);
  expect(geometry.middle).toEqual([24, 2]);
  expect(geometry.dotClip).toBe("inset(0px 11px round 1px)");
  expect(geometry.tracks).toBe(0);
  await page.setViewportSize({width: 1440, height: 1000});
  await expect(page.locator("main")).toHaveJSProperty("inert", false);
  await expect(page.locator("main > p")).toHaveCSS("opacity", "1");
  await expect(page.locator("#work-index")).toBeVisible();
});

test("the mobile index opens and follows project links without JavaScript", async ({ browser, baseURL }) => {
  const page = await browser.newPage({baseURL, javaScriptEnabled:false, viewport:{width:390, height:844}});
  try {
    await page.goto("/");
    await page.locator("#mobile-work summary").click();
    const menu = page.getByRole("navigation", {name:"Projects"});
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

test("category disclosures animate without arrow markers and honor reduced motion", async ({page}) => {
  await page.emulateMedia({reducedMotion:"no-preference"});
  await page.goto("/");
  const label = page.getByRole("navigation", {name:"Projects"}).getByText("Film projects", {exact:true});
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
