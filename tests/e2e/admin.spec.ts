import { test, expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { defaultDocument } from "../../src/lib/cms/default-content";
import { DEFAULT_CATEGORIES } from "../../src/lib/publishing/content";
import { resumePdf } from "../fixtures/resume";

const backend = "http://127.0.0.1:54329";
const homepageApi = "/api/admin/homepage";
const editor = (page: Page) => page.getByRole("textbox", { name: "Biography", exact: true });
const contact = (page: Page) => page.getByRole("textbox", { name: "Contact paragraph", exact: true });
const status = (page: Page) => page.locator("#editor-status");
const publish = (page: Page) => page.locator("#publish");
const review = (page: Page) => page.getByRole("dialog", { name: "Review homepage changes" });
const resumeFile = { name: "resume.pdf", mimeType: "application/pdf", buffer: resumePdf };
const hideDeveloperToolbar = "astro-dev-toolbar { display: none !important; }";

async function signIn(page: Page) {
  await page.goto("/admin");
  await page.getByLabel("Email", { exact: true }).fill("anya@example.test");
  await page.getByLabel("Password", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Homepage", exact: true })).toBeVisible();
  await expect(editor(page)).toBeVisible();
}

async function selectPhrase(page: Page, phrase: string) {
  await editor(page).focus();
  await editor(page).evaluate((root, phrase) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const offset = node.textContent!.indexOf(phrase);
      if (offset < 0) continue;
      const range = document.createRange();
      range.setStart(node, offset);
      range.setEnd(node, offset + phrase.length);
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);
      document.dispatchEvent(new Event("selectionchange"));
      return;
    }
    throw new Error("Phrase not found");
  }, phrase);
  await expect(page.getByRole("button", { name: "Add link", exact: true })).toBeEnabled();
}

async function publishHomepage(page: Page) {
  await publish(page).click();
  await expect(review(page)).toBeVisible();
  await review(page).getByRole("button", { name: "Publish changes", exact: true }).click();
  await expect(status(page)).toContainText("Published.");
}

test.beforeEach(async ({ context, request }) => {
  await context.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1"
    ? route.continue() : route.abort());
  await request.post(`${backend}/__reset`, { data: {} });
});

test("the public paragraph links directly to work without hover or focus previews", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".biography")).toHaveText(defaultDocument.segments.map(run => run.text).join(""), { useInnerText: true });
  const link = page.getByRole("link", { name: "TVM President.", exact: true });
  await link.hover();
  await link.focus();
  await expect(page.locator(".biography [role=tooltip], .biography img")).toHaveCount(0);
  await expect(link).toHaveAttribute("href", "/work/broadcast");
  await link.press("Enter");
  await expect(page).toHaveURL(/\/work\/broadcast$/);
});

test("anonymous access and cross-origin writes are denied; other site accounts get no access", async ({ page, request }) => {
  const response = await page.goto("/admin");
  const origin = new URL(page.url()).origin;
  expect(response!.headers()["cache-control"]).toContain("no-store");
  expect(response!.headers()["x-robots-tag"]).toContain("noindex");
  for (const path of [homepageApi, "/api/admin/content", "/api/admin/uploads", "/api/admin/uploads/00000000-0000-4000-8000-000000000001"]) {
    expect((await request.post(path, { headers: { Origin: origin }, data: {} })).status()).toBe(401);
    expect((await request.post(path, { headers: { Origin: "https://evil.example" }, data: {} })).status()).toBe(403);
  }
  for (const path of [homepageApi, `${homepageApi}?history=1`, "/api/admin/preview/homepage", "/api/admin/uploads/00000000-0000-4000-8000-000000000001"]) {
    expect((await request.get(path)).status()).toBe(401);
  }
  await page.getByLabel("Email", { exact: true }).fill("other@example.test");
  await page.getByLabel("Password", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("could not access");
  await expect(editor(page)).toHaveCount(0);
});

test("a pinned phrase stays on its project through withdrawal and republication", async ({ page, request }) => {
  await signIn(page);
  await page.getByRole("button", { name: "TVM President.", exact: true }).click();
  const destination = page.getByLabel("Destination type");
  await expect(destination).toHaveValue(`category:${DEFAULT_CATEGORIES[2].id}`);
  await destination.selectOption("project:screen-test");
  await publishHomepage(page);
  await page.goto("/");
  const link = page.getByRole("link", { name: "TVM President.", exact: true });
  await expect(link).toHaveAttribute("href", "/work/screen-test");
  await request.post(`${backend}/__state`, { data: { withdrawn: ["screen-test"] } });
  await page.reload();
  await expect(link).toHaveCount(0);
  await expect(page.locator(".biography")).toContainText("TVM President.");
  await request.post(`${backend}/__state`, { data: { withdrawn: [] } });
  await page.reload();
  await expect(link).toHaveAttribute("href", "/work/screen-test");
});

test("any selected phrase can follow a category, with undo and redo", async ({ page, request }) => {
  await request.post(`${backend}/__state`, { data: { longIndex: true } });
  await signIn(page);
  await editor(page).fill("Working on Campus stories.");
  await selectPhrase(page, "Campus stories");
  await page.getByRole("button", { name: "Add link", exact: true }).click();
  const destination = page.getByLabel("Destination type");
  await destination.selectOption(`category:${DEFAULT_CATEGORIES[2].id}`);
  await expect(page.locator("#linked-words")).toHaveText("Campus stories");
  await expect(page.locator("#link-destination-status")).toContainText("Currently follows Campus broadcast");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(destination).toHaveValue("");
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(destination).toHaveValue(`category:${DEFAULT_CATEGORIES[2].id}`);
  await publishHomepage(page);
  await page.goto("/");
  const automatic = page.locator(".biography").getByRole("link", { name: "Campus stories", exact: true });
  await expect(automatic).toHaveAttribute("href", "/work/broadcast");
  await request.post(`${backend}/__state`, { data: { withdrawn: ["broadcast"] } });
  await page.reload();
  await expect(automatic).toHaveAttribute("href", "/work/film-0");
  await request.post(`${backend}/__state`, { data: { longIndex: false } });
  await page.reload();
  await expect(automatic).toHaveCount(0);
  await expect(page.locator(".biography")).toHaveText("Working on Campus stories.");
});

test("private autosave, publication review and revision restore keep separate public snapshots", async ({ page, request }) => {
  await signIn(page);
  await expect(publish(page)).toBeDisabled();
  await editor(page).fill("The first private draft.");
  await expect(status(page)).toContainText("Draft saved privately.");
  const first = await (await page.request.get(homepageApi)).json();
  expect((await (await request.get("/")).text())).not.toContain("The first private draft.");
  await page.reload();
  await expect(editor(page)).toHaveText("The first private draft.");
  await editor(page).fill("The second private draft.");
  await expect(status(page)).toContainText("Draft saved privately.");
  await publish(page).click();
  await expect(review(page).locator("li")).toHaveText([/Biography/]);
  await review(page).getByRole("button", { name: "Cancel" }).click();
  await expect(publish(page)).toBeFocused();
  expect(await (await request.get("/")).text()).not.toContain("The second private draft.");
  await publishHomepage(page);
  expect(await (await request.get("/")).text()).toContain("The second private draft.");
  await page.getByRole("button", { name: "History", exact: true }).click();
  const history = page.getByRole("dialog", { name: "Homepage history" });
  await history.getByLabel("Saved revision").selectOption(String(first.draft.revision));
  await expect(history.locator("#homepage-history-selected")).toContainText("The first private draft.");
  await expect(history.locator("#homepage-history-current")).toContainText("The second private draft.");
  await history.getByRole("button", { name: "Restore as draft" }).click();
  await expect(editor(page)).toHaveText("The first private draft.");
  expect(await (await request.get("/")).text()).toContain("The second private draft.");
  await page.reload();
  await expect(editor(page)).toHaveText("The first private draft.");
});

test("CMS-011/033: correct a rejected international link without losing private edits", async ({ page, request }) => {
  await signIn(page);
  const copy = "Private biography about books.";
  await editor(page).fill(copy);
  await selectPhrase(page, "books");
  await page.getByRole("button", { name: "Add link", exact: true }).click();
  const url = page.getByLabel("Custom URL", { exact: true });
  const rejected = page.waitForResponse(response => response.url().endsWith(homepageApi) && !response.ok());
  await url.fill("https://bücher.example/");
  expect((await rejected).status()).toBe(428);
  await expect(status(page)).toContainText("Could not validate the international domain");
  await expect(page.getByRole("button", { name: "Check latest saved version" })).toBeHidden();
  await url.fill("https://books.example/");
  await expect(status(page)).toContainText("Draft saved privately.");
  await expect(publish(page)).toBeEnabled();
  await page.reload();
  await expect(editor(page)).toHaveText(copy);
  const { draft } = await (await page.request.get(homepageApi)).json();
  expect(draft.document.links[0].href).toBe("https://books.example/");
  expect(await (await request.get("/")).text()).not.toContain(copy);
});

test("previewing local biography does not publish; edit, link and sign out still work", async ({ page, request }) => {
  await signIn(page);
  await editor(page).fill("Anya makes films. See TVM.");
  await selectPhrase(page, "TVM");
  await page.getByRole("button", { name: "Add link", exact: true }).click();
  await page.getByLabel("Custom URL", { exact: true }).fill("https://www.tvmtelevision.com/");
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = page.getByRole("dialog", { name: "Private homepage preview" });
  await expect(preview).toBeVisible();
  await expect(preview.getByRole("button", { name: "Desktop" })).toHaveAttribute("aria-pressed", "true");
  const frame = preview.getByTitle("Private homepage preview");
  await expect(frame).toHaveCSS("width", "1440px");
  await expect(frame.contentFrame().locator(".biography")).toHaveText("Anya makes films. See TVM.");
  await preview.getByRole("button", { name: "Mobile" }).click();
  await expect(frame).toHaveCSS("width", "390px");
  await expect(preview.locator("#homepage-preview-status")).toBeEmpty();
  expect(await (await request.get("/")).text()).not.toContain("Anya makes films. See TVM.");
  await preview.getByRole("button", { name: "Close preview" }).click();
  await expect(page.getByRole("button", { name: "Preview", exact: true })).toBeFocused();
  await publishHomepage(page);
  const publicPage = await page.context().newPage();
  await publicPage.goto("/");
  await expect(publicPage.locator(".biography")).toHaveText("Anya makes films. See TVM.", { useInnerText: true });
  await expect(publicPage.getByRole("link", { name: "TVM", exact: true })).toHaveAttribute("href", "https://www.tvmtelevision.com/");
  await page.getByRole("button", { name: "Account", exact: true }).click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Edit Anya’s portfolio" })).toBeVisible();
});

test("Selected work has keyboard ordering, previews, promotion and recoverable unavailable placements", async ({ page, request }, info) => {
  const state = (data: object) => request.post(`${backend}/__state`, { data });
  await signIn(page);
  await page.setViewportSize({ width: 320, height: 720 });
  const first = page.getByLabel("Featured project 1");
  const second = page.getByLabel("Featured project 2");
  await expect(first).toHaveValue("broadcast");
  await expect(page.locator("[data-study-slot]").first().locator("img")).toBeVisible();
  await first.selectOption("screen-test");
  await expect(page.locator("#case-study-status")).toContainText("different project");
  await expect(publish(page)).toBeDisabled();
  await first.selectOption("broadcast");
  const moveUp = page.getByRole("button", { name: "Move placement 2 up" });
  await moveUp.focus();
  await moveUp.press("Enter");
  await expect(first).toHaveValue("screen-test");
  await expect(second).toHaveValue("broadcast");
  await expect(first).toBeFocused();
  await expect(page.locator("#case-study-status")).toContainText("Screen test · Film projects · Lead");
  await page.getByRole("button", { name: "Remove placement 2" }).click();
  await expect(second).toHaveValue("");
  await page.getByLabel("Placement label 1 (optional)").fill("Film");
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.getByRole("region", { name: "Selected work", exact: true }).screenshot({ path: info.outputPath("selected-work-320.png") });
  await publishHomepage(page);
  await page.reload();
  await expect(first).toHaveValue("screen-test");
  await expect(second).toHaveValue("");
  await expect(page.getByLabel("Placement label 1 (optional)")).toHaveValue("Film");

  await second.selectOption("broadcast");
  await publish(page).click();
  await expect(review(page).getByRole("button", { name: "Publish changes", exact: true })).toBeEnabled();
  await state({ withdrawn: ["broadcast"] });
  await review(page).getByRole("button", { name: "Publish changes", exact: true }).click();
  await expect(review(page).getByRole("alert")).toContainText("no longer published");
  await expect(review(page).getByRole("button", { name: "Publish changes", exact: true })).toBeDisabled();
  await review(page).getByRole("button", { name: "Cancel" }).click();
  await expect(second).toHaveValue("broadcast");
  await second.selectOption("");
  await expect(publish(page)).toBeDisabled();
  await expect(status(page)).toHaveText("The saved draft matches the live homepage.");
  await state({ withdrawn: [] });

  await page.goto("/");
  const studies = page.getByRole("article");
  await expect(studies).toHaveCount(2);
  await expect(studies.first()).toContainText("Read the credits.");
  await expect(studies.first().getByText("Film", { exact: true })).toBeVisible();
  await state({ publishedTitle: "Revised film" });
  await page.reload();
  await studies.first().getByRole("link", { name: "Revised film" }).click();
  await expect(page).toHaveURL(/\/work\/screen-test$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Revised film");

  await state({ withdrawn: ["screen-test"] });
  await page.goto("/");
  await expect(studies).toHaveCount(1);
  await expect(studies.first().getByText("Audience Strategy")).toBeVisible();
  await page.goto("/admin");
  await expect(first.locator("option:checked")).toHaveText("Not published: screen-test");
  await expect(page.locator("#placement-status-2")).toContainText("Lead");
  await state({ failWorkIndex: true });
  await page.reload();
  await expect(first.locator("option:checked")).toHaveText("Saved selection: screen-test");
  await expect(page.locator("#case-study-status")).toContainText("Couldn’t load published projects");
  await state({ failWorkIndex: false, withdrawn: ["screen-test", "audience-stories"] });
  await page.goto("/");
  await expect(page.locator("#selected-works")).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "All projects" }).getByRole("link")).toHaveText(["Campus broadcast"]);
  await state({ withdrawn: [] });
  await page.reload();
  await expect(studies.first().getByText("Film", { exact: true })).toBeVisible();
});

test("an uncertain save preserves the local document and offers a recovery copy and saved version", async ({ page, request }) => {
  await signIn(page);
  await page.route(`**${homepageApi}`, route => route.request().method() === "POST" ? route.abort("failed") : route.continue());
  await editor(page).fill("Local words after an uncertain save.");
  await expect(status(page)).toContainText("Publication paused");
  await expect(publish(page)).toBeDisabled();
  await expect(editor(page)).toHaveText("Local words after an uncertain save.");
  const downloaded = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download recovery copy" }).click();
  const download = await downloaded;
  expect(JSON.parse(await readFile(await download.path(), "utf8")).document.segments).toEqual([
    { text: "Local words after an uncertain save." },
  ]);
  await page.getByRole("button", { name: "Check latest saved version" }).click();
  const recovery = page.getByRole("dialog", { name: "Latest saved homepage" });
  await expect(recovery.locator("#homepage-latest-draft")).toContainText("A young media strategist");
  await expect(recovery.locator("#homepage-local-draft")).toContainText("Local words after an uncertain save.");
  await recovery.getByRole("button", { name: "Keep editing" }).click();
  await expect(editor(page)).toHaveText("Local words after an uncertain save.");
  expect(await (await request.get("/")).text()).not.toContain("Local words after an uncertain save.");
});

test("CMS-020/033: a conflicted PDF review retains its wording alongside the local draft", async ({ page, request }) => {
  await signIn(page);
  const draft = "Contact me by email or LinkedIn.";
  const reviewed = "Read my résumé, email me or visit LinkedIn.";
  await contact(page).fill(draft);
  await expect(status(page)).toContainText("Draft saved privately.");
  await page.getByLabel("Choose a PDF", { exact: true }).setInputFiles(resumeFile);
  await page.getByRole("button", { name: "Review résumé publication" }).click();
  const dialog = page.locator("#resume-review");
  await dialog.getByLabel("Contact wording to publish").fill(reviewed);
  await page.route(`**${homepageApi}`, route => route.request().method() === "POST"
    ? route.fulfill({ status: 409, json: { error: "Another editor saved changes." } }) : route.continue());
  await dialog.getByRole("button", { name: "Publish résumé and Contact" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Another editor");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download recovery copy" }).click();
  expect(JSON.parse(await readFile(await (await download).path(), "utf8"))).toMatchObject({
    document: { contact: { message: draft } }, reviewedContact: { message: reviewed },
  });
  await page.getByRole("button", { name: "Check latest saved version" }).click();
  await expect(page.locator("#homepage-local-draft")).toContainText(reviewed);
  expect(await (await request.get("/")).text()).not.toContain(reviewed);
});

test("a second tab cannot overwrite a newer homepage draft", async ({ page, request }) => {
  await signIn(page);
  const other = await page.context().newPage();
  await other.goto("/admin");
  await expect(editor(other)).toBeVisible();
  await editor(page).fill("Saved by the first tab.");
  await expect(status(page)).toContainText("Draft saved privately.");
  await editor(other).fill("Local edit in the second tab.");
  await expect(status(other)).toContainText("Publication paused");
  await expect(editor(other)).toHaveText("Local edit in the second tab.");
  await expect(publish(other)).toBeDisabled();
  await other.getByRole("button", { name: "Check latest saved version" }).click();
  await expect(other.locator("#homepage-latest-draft")).toContainText("Saved by the first tab.");
  expect(await (await request.get("/")).text()).not.toContain("Saved by the first tab.");
});

test("Contact edits preview locally and publish with the homepage revision", async ({ page, request }, info) => {
  await signIn(page);
  const message = contact(page);
  const email = page.getByLabel("Contact email", { exact: true });
  const linkedin = page.getByLabel("LinkedIn URL", { exact: true });
  await expect(message).toHaveValue(/^I’m looking for a job/);
  await expect(message).toHaveAccessibleDescription(/100 to 200 characters/);
  await expect(message).toHaveAttribute("maxlength", "600");
  await message.fill("For directing work, send me an email or find me on LinkedIn.");
  await email.fill("film+hello@example.org");
  await linkedin.fill("https://example.org/in/anya");
  await expect(page.locator("#contact-status")).toContainText("LinkedIn URL");
  await expect(publish(page)).toBeDisabled();
  await linkedin.fill("https://www.linkedin.com/in/example/");
  await expect(page.locator("#contact-preview span")).toHaveText(["email", "LinkedIn"]);
  const section = page.getByRole("region", { name: "Contact", exact: true });
  await section.screenshot({ path: info.outputPath("contact-editor.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await section.screenshot({ path: info.outputPath("contact-editor-mobile.png") });
  expect(await (await request.get("/")).text()).not.toContain("film+hello@example.org");
  await publishHomepage(page);
  await page.reload();
  await expect(email).toHaveValue("film+hello@example.org");
  const { document, revision } = await (await request.get(`${backend}/__state`)).json();
  delete document.contact;
  expect((await page.request.post("/api/admin/content", {
    headers: { Origin: new URL(page.url()).origin }, data: { document: { ...document, segments: [...document.segments, { text: " Unreviewed" }] }, revision },
  })).status()).toBe(409);
  await expect(await page.request.post("/api/admin/content", {
    headers: { Origin: new URL(page.url()).origin }, data: { document, revision },
  })).toBeOK();
  await page.goto("/#contact");
  await expect(section.getByRole("paragraph")).toHaveText("For directing work, send me an email or find me on LinkedIn.");
  await expect(section.getByRole("link", { name: "email", exact: true })).toHaveAttribute("href", "mailto:film+hello@example.org");
  const linkedInLink = section.getByRole("link", { name: "LinkedIn", exact: true });
  await expect(linkedInLink).toHaveAttribute("href", "https://www.linkedin.com/in/example/");
  await expect(linkedInLink).not.toHaveAttribute("target", "_blank");
  await expect(section.getByRole("link", { name: "résumé" })).toHaveCount(0);
  await request.post(`${backend}/__state`, { data: { hasResume: true } });
  await page.reload();
  await expect(section.getByRole("paragraph")).toHaveText("For directing work, send me an email or find me on LinkedIn.");
  await expect(section.getByRole("link", { name: "résumé" })).toHaveCount(0);
});

test("CONTACT-002/005: a full paragraph reflows at 200% in a short phone viewport", async ({ page }) => {
  await signIn(page);
  const message = "For film projects, ".padEnd(570, "some more text ") + "send an email or use LinkedIn.";
  expect(message).toHaveLength(600);
  await contact(page).fill(message);
  await publishHomepage(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 480 });
  await page.goto("/");
  await page.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
  await page.locator("header .contact").click();
  const region = page.locator("#contact");
  await expect(region.getByRole("paragraph")).toHaveText(message);
  await expect(region).toBeFocused();
  await expect(page.getByRole("banner")).toHaveCSS("height", "224px");
  const bounds = await region.evaluate(el => {
    const box = el.getBoundingClientRect();
    const text = el.querySelector("p")!.getBoundingClientRect();
    return {
      top: box.top, height: box.height, width: el.scrollWidth, visibleWidth: el.clientWidth,
      before: text.top - box.top, after: box.bottom - text.bottom,
    };
  });
  expect(bounds.top).toBeCloseTo(224, 0);
  expect(bounds.height).toBeGreaterThan(480);
  expect(bounds.width).toBe(bounds.visibleWidth);
  expect(Math.min(bounds.before, bounds.after)).toBeGreaterThan(0);
  await page.keyboard.press("Tab");
  await expect(region.getByRole("link", { name: "email" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(region.getByRole("link", { name: "LinkedIn" })).toBeInViewport();
});

test("missing Contact links can be saved privately but cannot be published", async ({ page, request }) => {
  await signIn(page);
  const { document, revision } = await (await request.get(`${backend}/__state`)).json();
  for (const [message, missing] of [
    ["Find me on LinkedIn.", ["email"]],
    ["Please email me.", ["LinkedIn"]],
    ["Emailing works, but try @LinkedIn.", ["email", "LinkedIn"]],
  ] as const) {
    await contact(page).fill(message);
    await expect(contact(page)).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#contact-missing-links li")).toContainText(missing.map(word => `Add “${word}”`));
    await expect(publish(page)).toBeDisabled();
    await expect(status(page)).toContainText("Draft saved privately.");
    const draft = await (await page.request.get(homepageApi)).json();
    expect(draft.draft.document.contact.message).toBe(message);
    const response = await page.request.post(homepageApi, {
      headers: { Origin: new URL(page.url()).origin },
      data: { action: "publish", revision: draft.draft.revision, publishedRevision: draft.published.revision,
        catalogueRevision: "0" },
    });
    expect(response.status()).toBe(400);
    const { error } = await response.json();
    for (const word of missing) expect(error).toContain(`Add “${word}”`);
    expect(await (await request.get(`${backend}/__state`)).json()).toMatchObject({ document, revision });
  }
  await contact(page).fill("Email or LinkedIn.");
  await expect(contact(page)).toHaveAttribute("aria-invalid", "false");
  await publishHomepage(page);
});

test("first résumé publishes reviewed Contact atomically; replacement and withdrawal keep unrelated edits private", async ({ page, request }) => {
  await signIn(page);
  await editor(page).fill("Unrelated private biography.");
  await expect(status(page)).toContainText("Draft saved privately.");
  await contact(page).fill("Reach out by email or LinkedIn.");
  const input = page.getByLabel("Choose a PDF", { exact: true });
  await input.setInputFiles(resumeFile);
  await expect(page.getByRole("link", { name: /Review selected PDF/ })).toHaveAttribute("href", /^blob:/);
  await page.getByRole("button", { name: "Review résumé publication", exact: true }).click();
  const dialog = page.locator("#resume-review");
  const wording = dialog.getByLabel("Contact wording to publish");
  const first = dialog.getByRole("button", { name: "Publish résumé and Contact" });
  await expect(first).toBeDisabled();
  await expect(dialog.getByRole("alert")).toContainText("Add “résumé”");
  const placed = "Reach out by email or LinkedIn, or see my résumé.";
  await wording.fill(placed);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Review résumé publication" })).toBeFocused();
  expect((await request.get("/api/publishing/resume")).status()).toBe(404);
  expect(await (await request.get("/")).text()).not.toContain(placed);
  await input.setInputFiles({ ...resumeFile, buffer: Buffer.from("not a PDF") });
  await page.getByRole("button", { name: "Review résumé publication", exact: true }).click();
  await wording.fill(placed);
  await first.click();
  await expect(dialog.getByRole("alert")).toContainText(/PDF/i);
  expect((await request.get("/api/publishing/resume")).status()).toBe(404);
  expect(await (await request.get("/")).text()).not.toContain(placed);
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await input.setInputFiles(resumeFile);
  await page.getByRole("button", { name: "Review résumé publication", exact: true }).click();
  await wording.fill(placed);
  await first.click();
  await expect(page.locator("#resume-status")).toHaveText("Résumé and Contact published.");
  await expect(contact(page)).toHaveValue(placed);
  expect(await (await request.get("/api/publishing/resume")).body()).toEqual(resumePdf);
  expect(await (await request.get("/")).text()).not.toContain("Unrelated private biography.");
  await contact(page).fill("A new draft: email, LinkedIn or my résumé.");
  await input.setInputFiles({ ...resumeFile, name: "replacement.pdf" });
  await page.getByRole("button", { name: "Review replacement", exact: true }).click();
  await expect(dialog).toContainText("replacement.pdf");
  await dialog.getByRole("button", { name: "Replace the résumé PDF" }).click();
  await expect(page.locator("#resume-status")).toHaveText("Résumé replaced.");
  expect(await (await page.request.get(homepageApi)).json()).toMatchObject({ published: { document: { contact: { message: placed } } } });
  await editor(page).fill("An additional local edit.");
  await page.getByRole("button", { name: "Unpublish résumé", exact: true }).click();
  const withdrawn = "A new note: contact me by email or LinkedIn.";
  await wording.fill(withdrawn);
  await dialog.getByRole("button", { name: "Unpublish résumé", exact: true }).click();
  await expect(page.locator("#resume-status")).toContainText("PDF remains in Media");
  await expect(editor(page)).toHaveText("An additional local edit.");
  await expect(status(page)).toContainText("Draft saved privately.");
  expect((await request.get("/api/publishing/resume")).status()).toBe(404);
  expect((await request.get("/resume")).status()).toBe(404);
  expect(await (await page.request.get(homepageApi)).json()).toMatchObject({
    hasResume: false,
    draft: { document: { contact: { message: withdrawn }, segments: [{ text: "An additional local edit." }] } },
    published: { document: { contact: { message: withdrawn }, segments: defaultDocument.segments } },
  });
});

test("the supplied Contact wording adds and removes the PDF link without edits", async ({ page, request }) => {
  await signIn(page);
  const supplied = await contact(page).inputValue();
  await page.getByLabel("Choose a PDF", { exact: true }).setInputFiles(resumeFile);
  await page.getByRole("button", { name: "Review résumé publication" }).click();
  const dialog = page.locator("#resume-review");
  await expect(dialog.locator("#resume-review-preview")).toContainText("have a look at my résumé");
  await dialog.getByRole("button", { name: "Publish résumé and Contact" }).click();
  await expect(page.locator("#resume-status")).toHaveText("Résumé and Contact published.");
  await expect(contact(page)).toHaveValue(supplied);
  const publicPage = await page.context().newPage();
  await publicPage.goto("/");
  await expect(publicPage.locator("#contact").getByRole("link", { name: "résumé", exact: true })).toHaveAttribute("href", "/resume");
  await page.getByRole("button", { name: "Unpublish résumé", exact: true }).click();
  await expect(dialog.locator("#resume-review-preview")).toHaveText(supplied);
  await dialog.getByRole("button", { name: "Unpublish résumé", exact: true }).click();
  await expect(page.locator("#resume-status")).toContainText("Résumé unpublished.");
  await publicPage.reload();
  await expect(publicPage.locator("#contact").getByRole("paragraph")).toHaveText(supplied);
  await expect(publicPage.locator("#contact").getByRole("link", { name: "résumé", exact: true })).toHaveCount(0);
  expect((await request.get("/api/publishing/resume")).status()).toBe(404);
});

test("obsolete controls are absent and old preview assets and Contact stills survive Homepage edits", async ({ page, request }) => {
  const id = "00000000-0000-4000-8000-000000000012";
  const { document, revision } = await (await request.get(`${backend}/__state`)).json();
  await page.goto("/admin");
  const origin = new URL(page.url()).origin;
  const login = await page.request.post("/api/admin/login", {
    headers: { Origin: origin }, form: { email: "anya@example.test", password: "test-password" }, maxRedirects: 0,
  });
  expect(login.status()).toBe(303);
  const publishSet = () => page.request.post("/api/admin/content", {
    headers: { Origin: origin }, data: { document: { ...document, contactStills: [id] }, revision },
  });
  expect((await publishSet()).ok()).toBe(false);
  expect(await (await request.get("/")).text()).not.toContain(id);
  await request.post(`${backend}/__state`, { data: { publishedAssets: [id] } });
  expect((await publishSet()).status()).toBe(409);
  await request.post(`${backend}/__state`, { data: { legacyStills: [id] } });
  await expect(await publishSet()).toBeOK();
  const publicBefore = (await (await request.get(`${backend}/__state`)).json()).document;
  await page.reload();
  await expect(editor(page)).toBeVisible();
  await page.getByRole("button", { name: "TVM President.", exact: true }).click();
  await expect(page.getByLabel("Preview title")).toHaveCount(0);
  await expect(page.getByLabel("Preview description")).toHaveCount(0);
  await expect(page.getByLabel("Preview image")).toHaveCount(0);
  await expect(page.getByLabel("Upload contact stills")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Contact stills" })).toHaveCount(0);
  await page.getByLabel("Destination type").selectOption("project:screen-test");
  await expect(status(page)).toContainText("Draft saved privately.");
  const saved = (await (await page.request.get(homepageApi)).json()).draft.document;
  expect(saved.links[0]).toMatchObject({ ...publicBefore.links[0], href: expect.stringContaining("/work/screen-test") });
  expect(saved.contactStills).toEqual([id]);
  await publishHomepage(page);
  expect((await (await request.get(`${backend}/__state`)).json()).document.contactStills).toEqual([id]);
  expect(await (await request.get("/")).text()).not.toContain(id);
});

test("plain-text paste and link undo work at 320px", async ({ page }, info) => {
  await signIn(page);
  await page.getByRole("button", { name: "TVM President.", exact: true }).click();
  await page.getByRole("button", { name: "Unlink", exact: true }).click();
  await expect(page.getByRole("button", { name: "TVM President.", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByRole("button", { name: "TVM President.", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "TVM President.", exact: true }).click();
  await page.screenshot({ path: info.outputPath("homepage-editor-desktop.png"), fullPage: true, style: hideDeveloperToolbar });
  await page.setViewportSize({ width: 320, height: 844 });
  await expect(page.getByLabel("Destination type")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.screenshot({ path: info.outputPath("homepage-editor-mobile.png"), fullPage: true, style: hideDeveloperToolbar });
  await editor(page).press("ControlOrMeta+a");
  await editor(page).evaluate(el => {
    const clipboard = new DataTransfer();
    clipboard.setData("text/html", "<p><strong>First line</strong></p><p>Second line</p>");
    clipboard.setData("text/plain", "First line\nSecond line");
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: clipboard, bubbles: true, cancelable: true }));
  });
  await expect(editor(page)).toHaveText("First line Second line");
  await expect(editor(page).locator("p")).toHaveCount(1);
  await expect(editor(page).locator("strong")).toHaveCount(0);
});
