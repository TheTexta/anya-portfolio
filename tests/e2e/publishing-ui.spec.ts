import { test, expect, type Page } from "@playwright/test";
import { mkdir, open, readFile, unlink } from "node:fs/promises";
import type { WorkBlock, WorkPost } from "../../src/scripts/publishing-api";
import { DEFAULT_CATEGORIES } from "../../src/lib/publishing/content";
import { defaultDocument } from "../../src/lib/cms/default-content";

const id = "00000000-0000-4000-8000-000000000432";
const categories = [{ id: "film", name: "Film projects" }, { id: "social", name: "Social media" }];
const backendOrigin = `http://127.0.0.1:${process.env.ANYA_E2E_BACKEND_PORT ?? 54329}`;

async function signIn(page: Page) {
  await page.goto("/admin");
  await page.getByLabel("Email", { exact: true }).fill("anya@example.test");
  await page.getByLabel("Password", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Workspace" }).getByRole("link", { name: "Homepage", exact: true })).toBeVisible();
}
async function mockSettings(page: Page) {
  await page.route("**/api/admin/publishing/categories", (route) => route.fulfill({ json: { categories, revision: 3 } }));
  await page.route("**/api/admin/publishing/resume", (route) => route.fulfill({ json: { hasResume: true } }));
  await page.route("**/api/admin/publishing/publication-impact?*", route => route.fulfill({ json: {
    biography: [], placements: [], categoryName: "Film projects", review: { publishedRevision: 0, catalogueRevision: "0" },
  } }));
}
async function openEditor(page: Page, blocks: WorkBlock[] = [], overrides: Partial<Pick<WorkPost, "title" | "slug" | "revision" | "status" | "categoryId">> = {}) {
  await mockSettings(page);
  const draft = { id, title: "A working draft", slug: "a-working-draft", categoryId: "film", revision: 0, status: "draft", blocks, ...overrides };
  await page.route(`**/api/admin/publishing/posts/${id}`, (route) => {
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
  await request.post(`${backendOrigin}/__reset`, { data: {} });
});

test("CMS-025: project filters distinguish a live snapshot from its newer saved draft", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  await mockSettings(page);
  const posts = [
    { id, title: "Private first cut", slug: "private-cut", categoryId: "film", revision: 2, status: "draft", hasUnpublishedChanges: true },
    { id: "00000000-0000-4000-8000-000000000433", title: "Published cut", slug: "published-cut", categoryId: "film", revision: 4, status: "published", hasUnpublishedChanges: false },
    { id: "00000000-0000-4000-8000-000000000434", title: "Revised cut", slug: "revised-cut", categoryId: "social", revision: 5, status: "published", hasUnpublishedChanges: true },
  ];
  await page.route("**/api/admin/publishing/posts", route => route.fulfill({ json: { posts } }));
  await signIn(page);
  await page.goto("/admin/posts");
  const filter = page.getByLabel("Show", { exact: true });
  await expect(page.locator("#post-list li")).toHaveCount(3);
  await filter.selectOption("published-with-changes");
  await expect(page.locator("#post-list li")).toHaveText(/Revised cut.*Published with changes/);
  await expect(page.getByRole("button", { name: /^Delete/ })).toHaveCount(0);
  const link = page.getByRole("link", { name: "Revised cut" });
  await filter.focus();
  await page.keyboard.press("Tab");
  await expect(link).toBeFocused();
  expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);

  await filter.selectOption("published");
  await expect(page.locator("#post-list li")).toHaveText(/Published cut.*Published$/);
  await filter.selectOption("draft");
  await expect(page.getByRole("link", { name: "Private first cut" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete “Private first cut”" })).toBeVisible();
});

test("CMS-027: review uses live placements and actual pinned and automatic biography phrases", async ({ page, request }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const backend = `${backendOrigin}/__state`;
  const tvm = DEFAULT_CATEGORIES[2];
  await request.post(backend, { data: { withdrawn: ["broadcast"] } });
  await openEditor(page, [], { title: "Restored broadcast", slug: "broadcast", categoryId: tvm.id });
  await page.unroute("**/api/admin/publishing/publication-impact?*");
  await page.route("**/api/admin/publishing/categories", route => route.fulfill({ json: { categories: DEFAULT_CATEGORIES, revision: 3 } }));
  await page.reload();
  const origin = new URL(page.url()).origin;
  const doc = {
    ...defaultDocument,
    segments: [...defaultDocument.segments, { text: " " }, { text: "Behind the broadcast", linkId: "pinned-broadcast" }],
    links: [...defaultDocument.links, { id: "pinned-broadcast", href: `${origin}/work/broadcast#credits`, title: "Broadcast", summary: "", image: null, imageAlt: "" }],
  };
  const homepage = "/api/admin/homepage";
  const headers = { Origin: origin };
  const initial = await (await page.request.get(homepage)).json();
  await expect(await page.request.post(homepage, {
    headers, data: { action: "save", revision: initial.draft.revision, document: doc },
  })).toBeOK();
  const { revision, publishedRevision, catalogueRevision } = await (await page.request.get(`${homepage}?review=1`)).json();
  const updated = await page.request.post(homepage, { headers, data: { action: "publish", revision, publishedRevision, catalogueRevision } });
  expect(updated.ok()).toBe(true);

  await request.post(backend, { data: { failWorkIndex: true } });
  let publications = 0;
  await page.route(`**/api/admin/publishing/posts/${id}/publish`, route => {
    publications++;
    expect(route.request().postDataJSON().review).toEqual({ publishedRevision: 1, catalogueRevision: "2" });
    return route.fulfill({ json: { id, status: "published", revision: 1 } });
  });
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const review = page.getByRole("dialog", { name: "Review before publishing" });
  await expect(review.getByRole("status")).toContainText("Couldn’t check the live homepage", { timeout: 12_000 });
  await expect(review.getByRole("button", { name: "Publish now" })).toBeDisabled();
  await request.post(backend, { data: { failWorkIndex: false } });
  await review.getByRole("button", { name: "Try checking impact again" }).click();
  await expect(review).toContainText("Public address: /work/broadcast");
  await expect(review).toContainText(/Selected work, placement 1: Restored broadcast.*Hidden → Lead/);
  await expect(review).toContainText(/Selected work, placement 2: Screen test.*Lead → Supporting 1/);
  await expect(review).toContainText("Biography “TVM President.” (newest in category): plain text → “Restored broadcast”.");
  await expect(review).toContainText("Biography “Behind the broadcast” (specific project): plain text → “Restored broadcast”.");
  await expect(review).toContainText("Suggestion:");
  expect(await review.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth)).toBe(true);
  expect(publications).toBe(0);

  await request.post(backend, { data: { withdrawn: ["broadcast", "screen-test"] } });
  await review.getByRole("button", { name: "Publish now" }).click();
  await expect(review.getByRole("status")).toContainText("homepage impact changed");
  expect(publications).toBe(0);
  await review.getByRole("button", { name: "Publish now" }).click();
  await expect(page.locator("#post-state")).toHaveText("Published · Saved");
  expect(publications).toBe(1);
});

test("CMS-027: review distinguishes automatic destinations when their titles match", async ({ page }) => {
  const film = DEFAULT_CATEGORIES[0];
  await openEditor(page, [], { title: "Screen test", slug: "a-different-film", categoryId: film.id });
  await page.unroute("**/api/admin/publishing/publication-impact?*");
  await page.route("**/api/admin/publishing/categories", route => route.fulfill({ json: { categories: DEFAULT_CATEGORIES, revision: 0 } }));
  await page.reload();
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  const review = page.getByRole("dialog", { name: "Review before publishing" });
  await expect(review).toContainText("Biography “Post-Credits Editor-in-Chief.” (newest in category): " +
    "“Screen test” (/work/screen-test) → “Screen test” (/work/a-different-film).");
});

for (const failure of ["conflict", "lost response", "server error", "unexpected revision"] as const) {
  test(`CMS-033: publication offers draft recovery after ${failure}`, async ({ page }) => {
    const draft = await openEditor(page);
    const error = "Draft changed elsewhere. Reload before publishing.";
    await page.route(`**/api/admin/publishing/posts/${id}/publish`, route => {
      switch (failure) {
        case "conflict":
          Object.assign(draft, { title: "Saved in another tab", revision: draft.revision + 1 });
          return route.fulfill({ status: 409, json: { error } });
        case "lost response":
          Object.assign(draft, { status: "published", revision: draft.revision + 1 });
          return route.abort("failed");
        case "server error":
          return route.fulfill({ status: 503, json: { error: "The publication could not be confirmed.", mediaCleanupPending: true } });
        case "unexpected revision":
          return route.fulfill({ json: { id, status: "published", revision: draft.revision } });
      }
    });
    const title = page.getByLabel("Title", { exact: true });
    await title.fill("My edited cut");
    await page.getByRole("button", { name: "Publish", exact: true }).click();
    await page.getByRole("button", { name: "Publish now" }).click();
    await expect(page.locator("#post-recovery")).toBeVisible();
    await expect(page.locator("#post-status")).toContainText(failure === "conflict" ? error : "Publication change not confirmed.");
    if (failure === "server error") await expect(page.locator("#post-status")).toContainText("Film cleanup is pending. Check Projects again shortly.");
    if (failure === "lost response") {
      await expect(page.locator("#post-status")).toContainText("Check Projects for film cleanup");
      await page.locator("#block-link").click();
      await expect(page.locator("#post-status")).toContainText("Select the words to link first.");
      await expect(page.locator("#post-status")).toContainText("Check Projects for film cleanup");
    }
    await expect(title).toHaveValue("My edited cut");
    await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Download local draft" }).click(),
    ]);
    expect(download.suggestedFilename()).toBe("anya-local-draft.json");
    expect(JSON.parse(await readFile(await download.path(), "utf8"))).toMatchObject({
      postId: id, basedOnRevision: 1, title: "My edited cut",
    });
    const latest = page.getByRole("link", { name: "Open latest draft" });
    await expect(latest).toHaveAttribute("target", "_blank");
    if (failure === "conflict") {
      const pending = {
        id: "unmerged", postId: id, status: "uploading", pendingAttachment: true,
        file: { name: "original.mp4", size: 8, type: "video/mp4", lastModified: 42 },
      };
      const key = `anya:publishing:videos:${id}`;
      await page.evaluate(({ key, pending }) => localStorage.setItem(key, JSON.stringify([pending])), { key, pending });
      const context = page.context();
      const writes: string[] = [];
      await context.route("**/api/admin/publishing/categories", route => route.fulfill({ json: { categories, revision: 3 } }));
      await context.route("**/api/admin/publishing/videos/unmerged", route => route.fulfill({ json: pending }));
      await context.route(`**/api/admin/publishing/posts/${id}`, route => {
        if (route.request().method() !== "GET") writes.push(route.request().method());
        return route.fulfill({ json: draft });
      });
      const [comparison] = await Promise.all([page.waitForEvent("popup"), latest.click()]);
      await expect(comparison.getByRole("textbox", { name: "Project body" })).toBeVisible();
      await expect(comparison.getByLabel("Title", { exact: true })).toHaveValue("Saved in another tab");
      await expect(comparison.locator('#post-body [data-content-type="video"]')).toHaveCount(0);
      await expect(comparison.locator("#post-state")).toHaveText("Draft · Saved");
      expect(writes).toEqual([]);
      expect(await comparison.evaluate(key => JSON.parse(localStorage.getItem(key)!), key)).toMatchObject([pending]);
      await comparison.close();
    }
    await expect(latest).toHaveAttribute("href", `/admin/posts/${id}?saved=1`);
  });
}

test("CMS-027: a new confirmation can publish while a cancelled impact check is pending", async ({ page }) => {
  const draft = await openEditor(page);
  const pending = Promise.withResolvers<void>();
  let impactChecks = 0;
  let publications = 0;
  await page.route("**/api/admin/publishing/publication-impact?*", async route => {
    if (++impactChecks === 2) {
      await pending.promise;
      return route.fulfill({ status: 503 });
    }
    return route.fallback();
  });
  await page.route(`**/api/admin/publishing/posts/${id}/publish`, route => {
    publications++;
    return route.fulfill({ json: { ...draft, status: "published", revision: 1 } });
  });
  const publish = page.getByRole("button", { name: "Publish", exact: true });
  const review = page.getByRole("dialog", { name: "Review before publishing" });
  const confirm = review.getByRole("button", { name: "Publish now" });
  try {
    await publish.click();
    await confirm.click();
    await expect.poll(() => impactChecks).toBe(2);
    await review.getByRole("button", { name: "Keep editing" }).click();
    await publish.click();
    await confirm.click();
    await expect(page.locator("#post-state")).toHaveText("Published · Saved");
    expect(publications).toBe(1);
  } finally {
    pending.resolve();
  }
});

test("CMS-027: an edit during the final impact check requires a fresh review", async ({ page }) => {
  const draft = await openEditor(page);
  const pending = Promise.withResolvers<void>();
  let impactChecks = 0;
  const publications: number[] = [];
  await page.route("**/api/admin/publishing/publication-impact?*", async route => {
    if (++impactChecks === 2) await pending.promise;
    return route.fallback();
  });
  await page.route(`**/api/admin/publishing/posts/${id}/publish`, route => {
    const { revision } = route.request().postDataJSON();
    publications.push(revision);
    return route.fulfill({ json: { ...draft, status: "published", revision: revision + 1 } });
  });

  const publish = page.locator("#post-publish");
  const review = page.getByRole("dialog", { name: "Review before publishing" });
  const confirm = review.getByRole("button", { name: "Publish now" });
  const title = page.getByLabel("Title", { exact: true });
  try {
    await publish.click();
    await confirm.click();
    await expect.poll(() => impactChecks).toBe(2);
    await title.evaluate(input => {
      if (!(input instanceof HTMLInputElement)) throw new Error("Expected project title");
      input.value = "Edited during impact check";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  } finally {
    pending.resolve();
  }
  await expect(review.getByRole("status")).toContainText("The draft changed");
  await expect(confirm).toBeDisabled();
  expect(publications).toEqual([]);
  await review.getByRole("button", { name: "Keep editing" }).click();
  await publish.click();
  await expect(review).toContainText("Edited during impact check");
  await confirm.click();
  await expect(page.locator("#post-state")).toHaveText("Published · Saved");
  expect(draft.title).toBe("Edited during impact check");
  expect(publications).toEqual([1]);
});

test("CMS-027: a 412 publication response requires opening and confirming a fresh review", async ({ page }) => {
  const draft = await openEditor(page);
  let catalogueRevision = "0";
  await page.route("**/api/admin/publishing/publication-impact?*", route => route.fulfill({ json: {
    biography: [], placements: [], categoryName: "Film projects",
    review: { publishedRevision: 0, catalogueRevision },
  } }));
  const publications: string[] = [];
  await page.route(`**/api/admin/publishing/posts/${id}/publish`, route => {
    publications.push(route.request().postDataJSON().review.catalogueRevision);
    if (publications.length === 1) {
      catalogueRevision = "1";
      return route.fulfill({ status: 412, json: { error: "The homepage impact changed. Open a new review before publishing.", mediaCleanupPending: true } });
    }
    return route.fulfill({ json: { ...draft, status: "published", revision: 1, mediaCleanupPending: false } });
  });
  const publish = page.getByRole("button", { name: "Publish", exact: true });
  await publish.click();
  const review = page.getByRole("dialog", { name: "Review before publishing" });
  await review.getByRole("button", { name: "Publish now" }).click();
  await expect(review).toBeHidden();
  await expect(page.locator("#post-status")).toContainText("homepage impact changed");
  await expect(page.locator("#post-status")).toContainText("Film cleanup is pending.");
  await expect(page.locator("#post-recovery")).toBeHidden();
  expect(publications).toEqual(["0"]);
  await publish.click();
  await review.getByRole("button", { name: "Publish now" }).click();
  await expect(page.locator("#post-state")).toHaveText("Published · Saved");
  await expect(page.locator("#post-status")).toHaveText("Published.");
  expect(publications).toEqual(["0", "1"]);
});

test("WORK-006/PROJECT-015/MEDIA-023: private details and decoration survive autosave, preview and reload", async ({page}) => {
  const image = { type:"image" as const, assetId:id, alt:"Backdrop", caption:"Opening frame", url:"/favicon.ico" };
  const draft = await openEditor(page, [image]);
  await page.getByText("Project details (optional)").click();
  await page.getByLabel("Production year").fill("20");
  await expect(page.getByText("Use four digits for the production year.")).toBeVisible();
  await page.getByLabel("Anya’s role").fill("Editor");
  await page.getByLabel("Client or organisation").fill("TVM");
  await page.getByLabel("Homepage excerpt").fill("From the cutting room.");
  await page.locator("#post-body figure").click();
  await page.getByLabel("Decorative image", {exact:true}).check();
  await expect(page.locator("#media-alt")).toBeDisabled();
  await page.getByLabel("Production year").fill("2026");
  await expect.poll(() => draft.revision, {timeout:8000}).toBe(1);
  expect(draft).toMatchObject({projectDetails:{role:"Editor", organisation:"TVM", year:"2026", homepageExcerpt:"From the cutting room."},
    blocks:[{type:"image", decorative:true, alt:"", caption:"Opening frame"}]});
  await page.reload();
  await expect(page.locator("#project-year")).toHaveValue("2026");
  const summary = page.locator("summary").filter({ hasText: "Project details (optional)" });
  await expect(summary).toContainText("Editor");
  await expect(summary).toContainText("TVM");
  await expect(summary).toContainText("2026");
  await expect(summary).toContainText("From the cutting room.");
  await page.locator("#post-preview-toggle").click();
  const preview = page.frameLocator("#post-preview iframe");
  await expect(preview.locator(".project-credit")).toHaveText("Editor · TVM · 2026");
  await expect(preview.locator("article > figure:first-child figcaption")).toHaveText("Opening frame");
  await expect(preview.locator("article")).not.toContainText("From the cutting room.");
});

test("homepage reviews the selected PDF locally and removes categories with revision and replacements", async ({ page }) => {
  await mockSettings(page);
  let uploads = 0;
  let categoryWrite: unknown;
  const record = { document: defaultDocument, revision: 3, updated_at: "2026-12-01T00:00:00Z" };
  const homepage = Promise.withResolvers<void>();
  await page.route("**/api/admin/homepage", (route) => {
    if (route.request().method() === "POST") {
      expect(route.request().headers()["content-type"]).toContain("multipart/form-data");
      uploads++;
    }
    return homepage.promise.then(() => route.fulfill({ json: { draft: record, published: record, hasResume: true } }));
  });
  await page.route("**/api/admin/publishing/categories", (route) => {
    if (route.request().method() === "PUT") {
      categoryWrite = route.request().postDataJSON();
      return route.fulfill({ json: { categories: [categories[1]], revision: 4 } });
    }
    return route.fulfill({ json: { categories, revision: 3 } });
  });
  await signIn(page);
  const pdf = page.getByLabel("Choose a PDF", { exact: true });
  try {
    await expect(page.locator("#category-status")).toHaveText("Category changes go live only after review.");
    await expect(pdf).toBeDisabled();
  } finally {
    homepage.resolve();
  }
  await expect(page.locator("#resume-state")).toHaveText("A résumé PDF is live.");
  await expect(pdf).toBeEnabled();
  await pdf.setInputFiles({ name: "resume.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\nLocal review fixture") });
  await expect(page.locator("#resume-status")).toHaveText("File selected. Open the review when you’re ready to publish it.");
  await expect(page.getByRole("link", { name: /Review selected PDF/ })).toHaveAttribute("href", /^blob:/);
  expect(uploads).toBe(0);
  await page.locator("#resume-upload").click();
  const pdfReview = page.getByRole("dialog", { name: "Replace the résumé PDF" });
  await expect(pdfReview).toContainText("Selected PDF: resume.pdf");
  expect(uploads).toBe(0);
  await pdfReview.locator("#resume-confirm").click();
  await expect(page.locator("#resume-status")).toHaveText("Résumé replaced.");
  await expect(page.getByRole("link", { name: /Review selected PDF/ })).toBeHidden();
  expect(uploads).toBe(1);
  await page.getByRole("button", { name: "Remove category 1", exact: true }).click();
  await page.getByLabel("Move projects from “Film projects” to", { exact: true }).selectOption("social");
  await page.getByRole("button", { name: "Review category changes", exact: true }).click();
  const categoryReview = page.getByRole("dialog", { name: "Review project categories" });
  await expect(categoryReview).toBeVisible();
  expect(categoryWrite).toBeUndefined();
  await categoryReview.getByRole("button", { name: "Publish category changes", exact: true }).click();
  await expect(categoryReview).toBeHidden();
  await expect(page.locator("#category-status")).toContainText("Project categories are live");
  expect(categoryWrite).toEqual({ categories: [categories[1]], revision: 3, replacements: { film: "social" } });
});

test("native BlockNote retains links and media metadata and stays within phone width", async ({ page }) => {
  await mockSettings(page);
  const draft = {
    id, title: "Production diary", slug: "production-diary", categoryId: "film", revision: 0, status: "draft",
    blocks: [
      { type: "paragraph", text: "Watch TVM.", links: [{ start: 6, end: 9, href: "https://example.test/film" }] },
      { type: "image", assetId: "image-1", alt: "A film still.", caption: "On set.", url: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" },
    ],
  };
  await page.route(`**/api/admin/publishing/posts/${id}`, (route) => {
    if (route.request().method() === "PUT") Object.assign(draft, route.request().postDataJSON(), { revision: draft.revision + 1 });
    return route.fulfill({ json: draft });
  });
  await signIn(page);
  await page.goto(`/admin/posts/${id}`);
  await expect(page.getByRole("textbox", { name: "Project body" })).toContainText("Watch TVM.");
  await page.evaluate(() => {
    const root = document.querySelector("#post-body")!;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node: Node | null;
    while ((node = walker.nextNode())) {
      const start = node.textContent?.indexOf("TVM") ?? -1;
      if (start < 0) continue;
      const range = document.createRange(); range.setStart(node, start); range.setEnd(node, start + 3);
      window.getSelection()!.removeAllRanges(); window.getSelection()!.addRange(range);
      document.dispatchEvent(new Event("selectionchange")); break;
    }
  });
  await page.getByRole("button", { name: "Add or edit link", exact: true }).click();
  await page.getByLabel("Link destination", { exact: true }).fill("https://example.test/final-film");
  await page.getByRole("button", { name: "Apply link", exact: true }).click();
  await expect(page.locator("#post-body a")).toHaveAttribute("href", "https://example.test/final-film");
  await page.locator("#post-body figure").click();
  await page.getByLabel("Image description", { exact: true }).fill("Anya at the camera.");
  await page.getByLabel("Caption (optional)", { exact: true }).fill("Production day.");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator("#post-status")).toContainText("Draft saved");
  expect(draft.blocks[0]).toEqual({ type: "paragraph", text: "Watch TVM.", links: [{ start: 6, end: 9, href: "https://example.test/final-film" }] });
  expect(draft.blocks[1]).toMatchObject({ type: "image", assetId: "image-1", alt: "Anya at the camera.", caption: "Production day." });
  await mkdir(".impeccable/review", { recursive: true });
  await page.screenshot({ path: ".impeccable/review/post-editor-desktop.png", fullPage: true, style: "astro-dev-toolbar {display:none!important}" });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByRole("button", { name: "Save draft", exact: true })).toBeVisible();
  await page.screenshot({ path: ".impeccable/review/post-editor-mobile.png", fullPage: true, style: "astro-dev-toolbar {display:none!important}" });
});

test("PLAYER-021/022: a film's captions and independent transcript survive autosave, reload and private preview", async ({page}) => {
  await page.route("**/api/admin/publishing/videos/remote-film", route => route.fulfill({json:{id:"remote-film",status:"ready"}}));
  const draft = await openEditor(page, [{type:"video",videoId:"remote-film"}]);
  await page.locator("#post-body figure").click();
  await expect(page.getByLabel("WebVTT (optional)")).toBeHidden();
  await expect(page.locator("#post-publish")).toBeEnabled();
  await page.getByText("Film accessibility", { exact: true }).click();
  await page.getByLabel("Track type").selectOption("subtitles");
  await page.getByLabel("Track language").fill("fr-CA");
  await page.getByLabel("WebVTT (optional)").fill("WEBVTT");
  await expect(page.getByText("Add at least one timed WebVTT cue.")).toBeVisible();
  await expect(page.locator("#post-publish")).toBeDisabled();
  const vtt = "WEBVTT\n\n00:00.000 --> 00:02.000\nBonjour";
  await page.getByLabel("Film transcript (optional)").fill("Bonjour <em>Marie</em>");
  await page.getByLabel("WebVTT (optional)").fill(vtt);
  await expect.poll(() => draft.blocks[0], {timeout:8000}).toMatchObject({track:{kind:"subtitles",language:"fr-CA",vtt},transcript:"Bonjour <em>Marie</em>"});
  await page.reload();
  await page.locator("#post-preview-toggle").click();
  const figure = page.frameLocator("#post-preview iframe").locator("article > figure:first-child");
  await expect(figure.locator("track")).toHaveAttribute("srclang","fr-CA");
  await figure.locator("summary").click();
  await expect(figure.locator("details p")).toHaveText("Bonjour <em>Marie</em>");
  await expect(figure.locator("details em")).toHaveCount(0);
});

test("opening a draft on another device shows confirmed bytes without a local upload journal", async ({ page }) => {
  await page.route("**/api/admin/publishing/videos/remote-film", (route) => route.fulfill({ json: {
    id: "remote-film", status: "uploading", size: 16, partSize: 4, parts: [{ partNumber: 1 }],
  } }));
  await openEditor(page, [{ type: "video", videoId: "remote-film" }]);
  await expect(page.locator("#video-job-list [data-progress]")).toHaveText("25% · Original upload in progress");
  await expect(page.getByRole("button", { name: "Reselect original to resume" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cancel upload" })).toHaveCount(0);
  expect(await page.evaluate(id => JSON.parse(localStorage.getItem(`anya:publishing:videos:${id}`) ?? "[]"), id)).toEqual([]);
});

test("cancelled and removed upload journals do not resurrect video blocks on reopen", async ({ page }) => {
  await mockSettings(page);
  const draft = { id, title: "Draft film", slug: "draft-film", categoryId: "film", revision: 0, status: "draft", blocks: [{ type: "paragraph", text: "Work in progress." }] };
  await page.route(`**/api/admin/publishing/posts/${id}`, (route) => route.fulfill({ json: draft }));
  let aborts = 0;
  await page.route("**/api/admin/publishing/videos/video-removed", (route) => route.fulfill({ json: { id: "video-removed", status: "uploading", partSize: 4 } }));
  await page.route("**/api/admin/publishing/videos/video-removed/abort", (route) => { aborts++; return route.fulfill({ json: { ok: true } }); });
  await signIn(page);
  await page.evaluate((id) => localStorage.setItem(`anya:publishing:videos:${id}`, JSON.stringify([{
    id: "video-removed", postId: id, status: "uploading", progress: 50, detached: true, pendingAttachment: false,
    file: { name: "original.mp4", size: 8, type: "video/mp4", lastModified: 42 }, fingerprint: "sha256:fixture", idempotencyKey: "creation-key",
  }])), id);
  await page.goto(`/admin/posts/${id}`);
  await expect(page.getByRole("textbox", { name: "Project body" })).toContainText("Work in progress.");
  await expect(page.locator('#post-body [data-content-type="video"]')).toHaveCount(0);
  await expect(page.getByText("Removed from this draft.", { exact: false })).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Cancel upload", exact: true }).click();
  await expect.poll(() => aborts).toBe(1);
  await expect(page.locator("#video-jobs")).toBeHidden();
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Project body" })).toBeVisible();
  await expect(page.locator('#post-body [data-content-type="video"]')).toHaveCount(0);
  await expect(page.locator("#video-jobs")).toBeHidden();
});

test("private playback refresh keeps the draft clean and restores its playback position", async ({ page }) => {
  await mockSettings(page);
  await page.addInitScript(() => { HTMLMediaElement.prototype.canPlayType = () => "probably"; });
  const draft = { id, title: "Private film", slug: "private-film", categoryId: "film", revision: 2, status: "draft",
    blocks: [{ type: "video", videoId: "preview-film", caption: "A retained original.", playbackUrl: "/test-video-preview?initial" }] };
  let previewRequests = 0;
  let saves = 0;
  await page.route(`**/api/admin/publishing/posts/${id}`, (route) => { if (route.request().method() === "PUT") saves++; return route.fulfill({ json: draft }); });
  await page.route("**/api/admin/publishing/videos/preview-film", (route) => route.fulfill({ json: { id: "preview-film", status: "ready" } }));
  await page.route("**/api/admin/publishing/videos/preview-film/preview", (route) => route.fulfill({ json: { playbackUrl: `/test-video-preview?renewal=${++previewRequests}` } }));
  await page.route("**/test-video-preview?*", (route) => route.fulfill({ status: 204 }));
  await signIn(page);
  await page.goto(`/admin/posts/${id}`);
  await expect(page.getByRole("textbox", { name: "Project body" })).toBeVisible();
  await expect.poll(() => previewRequests).toBe(1);
  await expect(page.getByRole("button", { name: "Save draft", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  const preview = page.frameLocator("#post-preview iframe");
  const video = preview.locator("video");
  await expect(video).toBeVisible();
  await video.evaluate((element: HTMLVideoElement) => {
    Object.defineProperty(element, "currentTime", { configurable: true, writable: true, value: 123.5 });
    Object.defineProperty(element, "duration", { configurable: true, value: 600 });
    Object.defineProperty(element, "paused", { configurable: true, value: false });
    element.play = () => Promise.resolve();
  });
  await preview.getByRole("button", { name: "Refresh private playback: A retained original.", exact: true }).click();
  await expect.poll(() => previewRequests).toBe(2);
  await expect(preview.getByRole("button", { name: "Refresh private playback: A retained original.", exact: true })).toBeEnabled();
  await video.evaluate((element: HTMLVideoElement) => { element.currentTime = 0; element.dispatchEvent(new Event("loadedmetadata")); });
  expect(await video.evaluate((element: HTMLVideoElement) => element.currentTime)).toBe(123.5);
  await expect(page.getByRole("button", { name: "Save draft", exact: true })).toBeDisabled();
  expect(saves).toBe(0);
});

test("the video picker obtains and enforces the site's configured upload policy", async ({ page }) => {
  await mockSettings(page);
  const draft = { id, title: "A new film", slug: "a-new-film", categoryId: "film", revision: 0, status: "draft", blocks: [] };
  await page.route(`**/api/admin/publishing/posts/${id}`, (route) => route.fulfill({ json: draft }));
  let policyReads = 0;
  let creations = 0;
  await page.route("**/api/admin/publishing/video-policy", (route) => { policyReads++; return route.fulfill({ json: { maxBytes: 8, contentTypes: ["video/mp4"], maxDurationSeconds: 1800 } }); });
  await page.route("**/api/admin/publishing/videos", (route) => { creations++; return route.fulfill({ status: 500, json: { error: "Should not create an oversized upload." } }); });
  await signIn(page);
  await page.goto(`/admin/posts/${id}`);
  await page.getByRole("button", { name: "Add video", exact: true }).click();
  await expect(page.locator("#media-upload-help")).toHaveText("MP4 · 8 bytes · 30 min max");
  await expect(page.locator("#media-upload-status")).toBeHidden();
  expect(policyReads).toBe(1);
  await page.getByLabel("Choose a file", { exact: true }).setInputFiles({ name: "original.mp4", mimeType: "video/mp4", buffer: Buffer.from("123456789") });
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.locator("#media-upload-status")).toContainText("configured size limit");
  expect(creations).toBe(0);
});

test("a 10 GiB video can resume at part 320; one extra byte is refused", async ({ page }, testInfo) => {
  const partSize = 32 * 1024 ** 2, maxBytes = 10 * 1024 ** 3;
  const path = testInfo.outputPath("boundary.mp4");
  await mkdir(testInfo.outputDir, { recursive: true });
  const source = await open(path, "wx");
  try {
    await source.truncate(maxBytes + 1);
    await page.route("**/api/admin/publishing/video-policy", route => route.fulfill({
      json: { maxBytes, maxDurationSeconds: 1800, contentTypes: ["video/mp4"] },
    }));
    let creations = 0;
    await page.route("**/api/admin/publishing/videos", route => {
      expect(route.request().postDataJSON().size).toBe(maxBytes);
      creations++;
      return route.fulfill({ json: { id: "boundary-video", status: "uploading", partSize } });
    });
    await page.route("**/api/admin/publishing/videos/boundary-video", route => route.fulfill({ json: {
      id: "boundary-video", status: "uploading", size: maxBytes, partSize,
      parts: Array.from({ length: 319 }, (_, i) => ({ partNumber: i + 1 })),
    } }));
    const parts: number[] = [];
    await page.route("**/api/admin/publishing/videos/boundary-video/parts", route => {
      parts.push(route.request().postDataJSON().partNumber);
      return route.fulfill({ json: { url: "http://127.0.0.1:4322/boundary-last-part" } });
    });
    await page.route("**/boundary-last-part", route => {
      const bytes = route.request().postDataBuffer();
      expect(bytes?.length).toBe(partSize);
      expect(bytes?.at(-1)).toBe(0x7b);
      return route.fulfill({ status: 200 });
    });
    await page.route("**/api/admin/publishing/videos/boundary-video/complete", route => route.fulfill({
      json: { id: "boundary-video", status: "processing", progress: { stage: "queued" } },
    }));
    await openEditor(page);
    await page.getByRole("button", { name: "Add video", exact: true }).click();
    await expect(page.locator("#media-upload-help")).toHaveText("MP4 · 10 GiB · 30 min max");
    const picker = page.getByLabel("Choose a file", { exact: true });
    const upload = page.getByRole("button", { name: "Upload", exact: true });
    await picker.setInputFiles(path);
    await upload.click();
    await expect(page.locator("#media-upload-status")).toContainText("configured size limit");
    expect(creations).toBe(0);

    await picker.setInputFiles([]);
    await source.truncate(maxBytes);
    await source.write(Buffer.from([0x7b]), 0, 1, maxBytes - 1);
    await picker.setInputFiles(path);
    await upload.click();
    await expect(page.locator("#video-job-list [data-progress]")).toHaveText("Processing · Queued");
    expect(creations).toBe(1);
    expect(parts).toEqual([320]);
  } finally {
    await source.close();
    await unlink(path);
  }
});

test("an ambiguous video creation resumes with its saved key and verifies the original sampled bytes", async ({ page }) => {
  await mockSettings(page);
  const draft = { id, title: "Resumable film", slug: "resumable-film", categoryId: "film", revision: 0, status: "draft",
    blocks: [{ type: "paragraph", text: "Writing continues during upload." }] };
  await page.route(`**/api/admin/publishing/posts/${id}`, (route) => {
    if (route.request().method() === "PUT") Object.assign(draft, route.request().postDataJSON(), { revision: draft.revision + 1 });
    return route.fulfill({ json: draft });
  });
  await page.route("**/api/admin/publishing/video-policy", (route) => route.fulfill({ json: { maxBytes: 1024, contentTypes: ["video/mp4"] } }));
  const creations: { idempotencyKey: string; fingerprint: string; contentType: string }[] = [];
  await page.route("**/api/admin/publishing/videos", (route) => {
    creations.push(route.request().postDataJSON());
    return creations.length === 1 ? route.abort("failed")
      : route.fulfill({ json: { id: "resumable-video", status: "uploading", partSize: 4 } });
  });
  let processing = false;
  await page.route("**/api/admin/publishing/videos/resumable-video", (route) => route.fulfill({ json: {
    id: "resumable-video", status: processing ? "processing" : "uploading", partSize: 4, parts: [{ partNumber: 1 }],
    progress: processing ? { stage: "encoding", height: 720, percent: 57 } : undefined,
  } }));
  const requestedParts: number[] = [];
  let authorizePart!: () => void;
  const authorization = new Promise<void>((resolve) => { authorizePart = resolve; });
  await page.route("**/api/admin/publishing/videos/resumable-video/parts", async (route) => {
    requestedParts.push(route.request().postDataJSON().partNumber);
    await authorization;
    return route.fulfill({ json: { url: "http://127.0.0.1:4322/test-original-part" } });
  });
  await page.route("**/test-original-part", (route) => route.fulfill({ status: 200 }));
  await page.route("**/api/admin/publishing/videos/resumable-video/complete", (route) => {
    expect(route.request().postDataJSON()).toEqual({}); processing = true;
    return route.fulfill({ json: { id: "resumable-video", status: "processing", progress: { stage: "queued" } } });
  });
  const selectOriginal = (bytes: string) => page.evaluate((bytes) => {
    const input = document.querySelector<HTMLInputElement>("#post-media-file")!;
    const transfer = new DataTransfer(); transfer.items.add(new File([bytes], "original.m4v", { type: "video/x-m4v", lastModified: 42 }));
    input.files = transfer.files; input.dispatchEvent(new Event("change", { bubbles: true }));
  }, bytes);
  await signIn(page);
  await page.goto(`/admin/posts/${id}`);
  await page.getByRole("button", { name: "Add video", exact: true }).click();
  await expect(page.locator("#post-media-file")).toBeEnabled();
  await expect(page.locator("#media-upload-help")).toHaveText("MP4 · 1,024 bytes");
  await selectOriginal("abcdefgh");
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByRole("button", { name: "Reselect original to resume", exact: true })).toBeVisible();
  await expect(page.locator("#media-upload-panel")).toBeHidden();
  await expect(page.locator("#video-job-list [role=alert]")).toHaveCount(1);
  expect(creations).toHaveLength(1);
  expect(creations[0]?.idempotencyKey).toMatch(/^[a-f0-9-]{36}$/);
  expect(creations[0]?.contentType).toBe("video/mp4");
  expect(await page.evaluate((id) => JSON.parse(localStorage.getItem(`anya:publishing:videos:${id}`)!)[0].file.type, id)).toBe("video/x-m4v");
  let releaseDraft!: () => void;
  const delayedDraft = new Promise<void>((resolve) => { releaseDraft = resolve; });
  await page.route(`**/api/admin/publishing/posts/${id}`, async (route) => {
    await delayedDraft; await route.fallback();
  }, { times: 1 });
  const loadingDraft = page.waitForRequest(`**/api/admin/publishing/posts/${id}`);
  await page.reload({ waitUntil: "domcontentloaded" }); await loadingDraft;
  await expect(page.locator("#video-jobs")).toBeHidden();
  releaseDraft();
  await page.getByRole("button", { name: "Reselect original to resume", exact: true }).click();
  await expect(page.locator("#post-media-file")).toBeEnabled();
  await selectOriginal("abcdEfgh");
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.locator("#media-upload-status")).toContainText("not the original");
  expect(creations).toHaveLength(1);
  await selectOriginal("abcdefgh");
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.locator("#video-job-list [data-progress]")).toHaveText("50% · Uploading part 2/2");
  authorizePart();
  await expect(page.locator("#video-job-list [data-progress]")).toHaveText("Processing · Queued");
  await expect(page.locator("#video-job-list progress")).not.toHaveAttribute("value", /.+/);
  await expect(page.locator("#media-upload-panel")).toBeHidden();
  expect(creations).toHaveLength(2);
  expect(creations[1]).toMatchObject({ idempotencyKey: creations[0]!.idempotencyKey, fingerprint: creations[0]!.fingerprint, contentType: "video/mp4" });
  expect(requestedParts).toEqual([2]);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator("#post-status")).toContainText("Draft saved");
  await page.reload();
  await expect(page.locator('#post-body [data-content-type="video"]')).toHaveCount(1);
  await expect(page.locator("#video-job-list [data-progress]")).toHaveText("57% · Processing · Encoding 720p");
  await expect(page.locator("#video-job-list progress")).toHaveAttribute("value", "57");
  expect(creations).toHaveLength(2);
});

test("slash commands filter the four supported blocks and replace queries with keyboard-selected H2 and paragraph blocks", async ({ page }) => {
  const draft = await openEditor(page);
  const body = page.getByRole("textbox", { name: "Project body" });
  await expect(page.locator("#post-status")).toBeHidden();
  await body.click(); await page.keyboard.type("/");
  const menu = page.getByRole("listbox", { name: "Block commands" });
  await expect(menu.getByRole("option")).toHaveText(["Paragraph", "Heading (H2)", "Image", "Video"]);
  await expect(menu).toBeVisible();
  await expect(body).toHaveAttribute("aria-controls", "block-command-menu");
  await expect(body).toHaveAttribute("aria-activedescendant", "block-command-paragraph");
  await expect(body).not.toHaveAttribute("aria-expanded");
  await page.keyboard.press("End");
  await expect(menu.getByRole("option", { name: "Video", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Home"); await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
  await expect(menu).toBeHidden();
  await expect(page.locator('#post-body [data-content-type="heading"]')).toHaveCount(1);
  await page.keyboard.type("Section");
  await page.keyboard.press("Enter"); await page.keyboard.type("/text");
  await expect(menu.getByRole("option")).toHaveText(["Paragraph"]);
  await page.keyboard.press("Enter"); await page.keyboard.type("Body copy.");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator("#post-status")).toHaveText("Draft saved. Not published.");
  expect(draft.blocks).toEqual([{ type: "heading", text: "Section" }, { type: "paragraph", text: "Body copy." }]);
  await page.getByLabel("Title", { exact: true }).fill("Changed after saving");
  await expect(page.locator("#post-status")).toBeHidden();
  await page.getByRole("button", { name: "Add heading", exact: true }).click();
  await expect(page.locator('#post-body [data-content-type="heading"]')).toHaveCount(2);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.locator('#post-body [data-content-type="heading"]')).toHaveCount(1);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await expect(page.locator('#post-body [data-content-type="heading"]')).toHaveCount(2);
});

test("Escape dismisses a no-match slash menu without swallowing literal text or normal editing", async ({ page }) => {
  const draft = await openEditor(page);
  const body = page.getByRole("textbox", { name: "Project body" });
  await body.click(); await page.keyboard.type("/not-a-command");
  await expect(page.getByText("No matching blocks", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("listbox", { name: "Block commands" })).toBeHidden();
  await expect(body).not.toHaveAttribute("aria-controls");
  await expect(body).not.toHaveAttribute("aria-activedescendant");
  await expect(body).not.toHaveAttribute("aria-expanded");
  await page.keyboard.type(" literal");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator("#post-status")).toContainText("Draft saved");
  expect(draft.blocks).toEqual([{ type: "paragraph", text: "/not-a-command literal" }]);
});

test("a delayed slash image replaces its query block at the chosen position after the caret moves", async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  let uploading = false;
  await page.route("**/api/admin/publishing/images", async (route) => {
    uploading = true; await pending;
    return route.fulfill({ json: { id: "anchored-image", url: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==" } });
  });
  const draft = await openEditor(page, [{ type: "paragraph", text: "Before" }, { type: "paragraph", text: "" }, { type: "paragraph", text: "After" }]);
  const paragraphs = page.locator('#post-body [data-content-type="paragraph"]');
  await paragraphs.nth(1).locator(".bn-inline-content").click({ position: { x: 2, y: 10 } });
  await expect(page.locator("#block-current")).toHaveText("Block 2: paragraph");
  await page.keyboard.type("/photo");
  await expect(paragraphs.nth(1)).toHaveText("/photo");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("listbox", { name: "Block commands" })).toBeHidden();
  await page.getByLabel("Choose a file", { exact: true }).setInputFiles({ name: "still.png", mimeType: "image/png", buffer: Buffer.from("fixture image") });
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect.poll(() => uploading).toBe(true);
  await expect(page.locator("#post-delete")).toBeDisabled();
  await expect(page.locator("#media-file-summary")).toContainText("still.png");
  await expect(page.getByRole("progressbar", { name: "Image upload progress" })).toBeVisible();
  await paragraphs.nth(2).locator(".bn-inline-content").click(); await page.keyboard.press("End"); await page.keyboard.type(" — still writing");
  release();
  await expect(page.locator('#post-body [data-content-type="image"]')).toHaveCount(1);
  await expect(page.locator("#post-body .bn-block-content")).toHaveCount(3);
  await page.getByLabel("Image description", { exact: true }).fill("An anchored still.");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator("#post-status")).toContainText("Draft saved");
  expect(draft.blocks).toEqual([
    { type: "paragraph", text: "Before" }, { type: "image", assetId: "anchored-image", alt: "An anchored still." },
    { type: "paragraph", text: "After — still writing" },
  ]);
});

test("a delayed video creation anchors the slash block and canonicalizes an empty browser MIME", async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  let creation: { contentType: string } | undefined;
  await page.route("**/api/admin/publishing/video-policy", (route) => route.fulfill({ json: { maxBytes: 1024, contentTypes: ["video/quicktime"] } }));
  await page.route("**/api/admin/publishing/videos", async (route) => {
    creation = route.request().postDataJSON(); await pending;
    return route.fulfill({ json: { id: "anchored-video", status: "uploading" } });
  });
  let processing = false;
  await page.route("**/api/admin/publishing/videos/anchored-video", (route) => route.fulfill({ json: {
    id: "anchored-video", status: processing ? "processing" : "uploading", partSize: 4, parts: [],
  } }));
  await page.route("**/api/admin/publishing/videos/anchored-video/parts", (route) => route.fulfill({ json: { url: "http://127.0.0.1:4322/test-anchored-part" } }));
  await page.route("**/test-anchored-part", (route) => route.fulfill({ status: 200 }));
  await page.route("**/api/admin/publishing/videos/anchored-video/complete", (route) => {
    processing = true; return route.fulfill({ json: { id: "anchored-video", status: "processing" } });
  });
  const draft = await openEditor(page, [{ type: "paragraph", text: "Before" }, { type: "paragraph", text: "" }, { type: "paragraph", text: "After" }]);
  const paragraphs = page.locator('#post-body [data-content-type="paragraph"]');
  await paragraphs.nth(1).locator(".bn-inline-content").click({ position: { x: 2, y: 10 } });
  await expect(page.locator("#block-current")).toHaveText("Block 2: paragraph");
  await page.keyboard.type("/vid");
  await expect(paragraphs.nth(1)).toHaveText("/vid");
  await page.keyboard.press("Enter");
  await expect(page.locator("#post-media-file")).toBeEnabled();
  await expect(page.locator("#post-media-file")).toHaveAttribute("accept", /\.mov/);
  await page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>("#post-media-file")!;
    const transfer = new DataTransfer(); transfer.items.add(new File(["abcdefgh"], "original.MOV", { type: "", lastModified: 42 }));
    input.files = transfer.files;
  });
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect.poll(() => creation?.contentType).toBe("video/quicktime");
  await expect(page.locator("#post-delete")).toBeDisabled();
  await paragraphs.nth(2).locator(".bn-inline-content").click(); await page.keyboard.press("End"); await page.keyboard.type(" — still writing");
  release();
  await expect(page.locator("#video-job-list")).toContainText("Processing");
  await expect(page.locator("#post-body .bn-block-content")).toHaveCount(3);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator("#post-status")).toContainText("Draft saved");
  expect(draft.blocks).toEqual([
    { type: "paragraph", text: "Before" }, { type: "video", videoId: "anchored-video" }, { type: "paragraph", text: "After — still writing" },
  ]);
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeDisabled();
});

test("conditional load/save errors remain visible and saving a published post stays private", async ({ page }) => {
  await mockSettings(page);
  const draft = { id, title: "Published film", slug: "published-film", categoryId: "film", revision: 2, status: "published", blocks: [{ type: "paragraph", text: "Original" }] };
  let reads = 0; let writes = 0;
  await page.route(`**/api/admin/publishing/posts/${id}`, (route) => {
    if (route.request().method() === "GET" && ++reads === 1) return route.fulfill({ status: 503, json: { error: "Draft unavailable. Try loading again." } });
    if (route.request().method() === "PUT") {
      if (++writes === 1) return route.fulfill({ status: 409, json: { error: "Draft changed elsewhere. Reload before saving." } });
      Object.assign(draft, route.request().postDataJSON(), { revision: draft.revision + 1 });
    }
    return route.fulfill({ json: draft });
  });
  await signIn(page); await page.goto(`/admin/posts/${id}`);
  await expect(page.locator("#post-status")).toHaveText("Draft unavailable. Try loading again.");
  await page.getByRole("button", { name: "Try loading again", exact: true }).click();
  await expect(page.locator("#post-status")).toBeHidden();
  await expect(page.getByRole("button", { name: "Update published project", exact: true })).toBeVisible();
  await page.getByLabel("Title", { exact: true }).fill("Private revision");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator("#post-status")).toHaveText("Draft changed elsewhere. Reload before saving.");
  await expect(page.locator("#post-delete")).toBeHidden();
  await page.getByLabel("Title", { exact: true }).fill("Still private");
  await expect(page.locator("#post-status")).toHaveText("Draft changed elsewhere. Reload before saving.");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator("#post-status")).toHaveText("Draft saved. Published version unchanged.");
});

test("autosave serializes private writes and retains edits made during a slow save", async ({ page }) => {
  const draft = await openEditor(page);
  const writes: { title: string; revision: number }[] = [];
  let resume!: () => void;
  const gate = new Promise<void>(resolve => { resume = resolve; });
  await page.route(`**/api/admin/publishing/posts/${id}`, async route => {
    const data = route.request().postDataJSON();
    writes.push({ title: data.title, revision: data.revision });
    if (writes.length === 1) await gate;
    Object.assign(draft, data, { revision: draft.revision + 1 });
    return route.fulfill({ json: draft });
  });
  const title = page.getByLabel("Title", { exact: true });
  await title.fill("First edit");
  await expect(page.locator("#post-state")).toContainText("Saving draft");
  await expect(page.locator("#post-delete")).toBeDisabled();
  await title.fill("Second edit");
  await expect(page.locator("#post-publish")).toBeDisabled();
  resume();
  await expect(page.locator("#post-state")).toHaveText("Draft · Saved", { timeout: 8000 });
  expect(writes).toEqual([{ title: "First edit", revision: 0 }, { title: "Second edit", revision: 1 }]);
  await expect(title).toHaveValue("Second edit");
});

test("an undo during a committed autosave with a lost response is saved against the verified revision", async ({ page }) => {
  const draft = await openEditor(page);
  const writes: number[] = [];
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**/api/admin/publishing/posts/${id}`, async route => {
    if (route.request().method() === "PUT") {
      const input = route.request().postDataJSON();
      writes.push(input.revision);
      Object.assign(draft, input, { revision: draft.revision + 1 });
      if (writes.length === 1) { await gate; return route.abort("failed"); }
    }
    return route.fulfill({ json: draft });
  });
  const title = page.locator("#post-title");
  await title.fill("Temporary edit");
  await expect.poll(() => writes.length).toBe(1);
  await title.fill("A working draft");
  release();
  await expect.poll(() => draft.revision, { timeout: 8000 }).toBe(2);
  await expect(page.locator("#post-state")).toHaveText("Draft · Saved");
  expect(writes).toEqual([0, 1]);
  expect(draft.title).toBe("A working draft");
});

test("unconfirmed saves keep the editor dirty, pause autosave and block publication", async ({ page }) => {
  await openEditor(page);
  let writes = 0;
  await page.route(`**/api/admin/publishing/posts/${id}`, route => {
    if (route.request().method() === "PUT") writes++;
    return route.abort("failed");
  });
  await page.locator("#post-title").fill("Unconfirmed edit");
  await page.locator("#post-save").click();
  await expect(page.locator("#post-state")).toContainText("Save unconfirmed");
  await page.locator("#post-title").fill("A working draft");
  await expect(page.locator("#post-publish")).toBeDisabled();
  await expect(page.locator("#post-save")).toBeEnabled();
  await expect(page.locator("#post-delete")).toBeDisabled();
  expect(writes).toBe(1);
});

test("library replacement changes only the selected image, preserves its caption and supports undo", async ({ page }, info) => {
  const original = { type: "image" as const, assetId: "00000000-0000-4000-8000-000000000001", alt: "First still", caption: "Opening scene" };
  const second = { ...original, caption: "Closing scene" };
  const replacement = "00000000-0000-4000-8000-000000000002";
  const draft = await openEditor(page, [original, second]);
  await page.route("**/api/admin/publishing/images/*", route => route.fulfill({ status: 404 }));
  await page.route("**/api/admin/publishing/media?*", route => {
    expect(new URL(route.request().url()).searchParams.get("kind")).toBe("image");
    return route.fulfill({ json: { items: [{
      id: replacement, kind: "image", label: "Second still", alt: "New description", visibility: { published: true },
      usedIn: [{ title: "Another project", visibility: "published", revision: 4 }], usageCount: 1,
    }], limit: 12, nextOffset: null } });
  });
  await page.locator("#post-body figure").last().click();
  await page.locator("#media-replace").click();
  await page.locator("#media-browse").click();
  await expect(page.locator("#media-library")).toContainText("Another project — Published, revision 4");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator("#media-library")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator("#media-upload-panel").screenshot({ path: info.outputPath(`library-${width}.png`) });
  }
  await page.getByRole("button", { name: "Choose image: Second still" }).click();
  await expect(page.locator("#media-caption")).toHaveValue(second.caption);
  await expect(page.locator("#media-alt")).toHaveValue("New description");
  await expect(page.locator("#media-replacement-note")).toContainText("Check its description");
  await page.locator("#block-undo").click();
  await expect(page.locator("#post-body figure").last()).toHaveAttribute("aria-label", "First still");
  await page.locator("#block-redo").click();
  await page.locator("#post-save").click();
  await expect(page.locator("#post-state")).toContainText("Saved");
  expect(draft.blocks).toEqual([original, { ...second, assetId: replacement, alt: "New description" }]);
  await page.locator("#post-preview-toggle").click();
  const still = page.frameLocator("#post-preview iframe").locator("article img").last();
  await expect(still).toHaveAttribute("width", "512");
  await expect(still).toHaveAttribute("height", "1024");
});

test("CMS-030: replacing one film keeps optional text on both placements and requests review", async ({ page }) => {
  const track = { kind: "captions" as const, language: "en", vtt: "WEBVTT\n\n00:00.000 --> 00:02.000\nOpening" };
  const original = { type: "video" as const, videoId: "original", caption: "Opening cut", track };
  const second = { ...original, caption: "Closing cut", transcript: "Closing transcript" };
  const draft = await openEditor(page, [original, second]);
  await page.route("**/api/admin/publishing/media?*", route => route.fulfill({ json: {
    items: [{ id: "new-film", kind: "video", label: "New cut", visibility: {}, usageCount: 0, usedIn: [] }],
    limit: 12, nextOffset: null,
  } }));
  await page.locator("#post-body figure").last().click();
  await page.locator("#media-replace").click();
  await page.locator("#media-browse").click();
  await page.getByRole("button", { name: "Choose video: New cut" }).click();
  await expect(page.locator("#media-replacement-note")).toContainText("Check any timed text and transcript");
  await expect(page.getByLabel("Caption (optional)")).toHaveValue(second.caption);
  await page.getByText("Film accessibility", { exact: true }).click();
  await expect(page.getByLabel("WebVTT (optional)")).toHaveValue(track.vtt);
  await expect(page.getByLabel("Film transcript (optional)")).toHaveValue(second.transcript);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.locator("#post-status")).toContainText("Draft saved");
  expect(draft.blocks).toEqual([original, { ...second, videoId: "new-film" }]);
});

test("a removed video placement cannot be revived by a late upload reservation", async ({ page }) => {
  await openEditor(page, [{ type: "paragraph", text: "Anchor" }, { type: "paragraph", text: "Keep" }]);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/admin/publishing/video-policy", route => route.fulfill({ json: { maxBytes: 100, contentTypes: ["video/mp4"] } }));
  await page.route("**/api/admin/publishing/videos", async route => {
    await gate;
    return route.fulfill({ json: { id: "late-film" } });
  });
  await page.route("**/api/admin/publishing/videos/late-film", route => route.fulfill({ json: { id: "late-film", status: "uploading" } }));
  await page.getByText("Anchor", { exact: true }).click();
  await page.locator("#block-video").click();
  await expect(page.locator("#post-media-file")).toBeEnabled();
  await page.locator("#post-media-file").setInputFiles({ name: "late.mp4", mimeType: "video/mp4", buffer: Buffer.from("film") });
  await page.locator("#media-upload-start").click();
  await expect(page.locator("#video-job-list")).toContainText("Uploading · starting transfer");
  page.once("dialog", dialog => dialog.accept());
  await page.locator("#block-remove").click();
  release();
  await expect(page.locator("#video-job-list")).toContainText("insertion block was removed");
  await page.locator("#post-save").click();
  await expect(page.locator("#post-state")).toHaveText("Draft · Saved");
  await page.reload();
  await expect(page.locator("#post-body")).toContainText("Keep");
  await expect(page.locator('#post-body [data-content-type="video"]')).toHaveCount(0);
});

test("reusing a film checks readiness again after undo and ignores the old placement's pending response", async ({ page }) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let reads = 0;
  await page.route("**/api/admin/publishing/video-policy", route => route.fulfill({ json: { maxBytes: 100, contentTypes: ["video/mp4"] } }));
  await page.route("**/api/admin/publishing/media?*", route => route.fulfill({ json: { items: [{
    id: "library-film", kind: "video", label: "Behind the scenes", visibility: { draft: true }, usedIn: [], usageCount: 0,
  }], limit: 12, nextOffset: null } }));
  await page.route("**/api/admin/publishing/videos/library-film", async route => {
    if (++reads === 1) {
      await gate;
      return route.fulfill({ json: { id: "library-film", status: "failed" } });
    }
    return route.fulfill({ json: { id: "library-film", status: "ready" } });
  });
  await page.route("**/api/admin/publishing/videos/library-film/preview", route => route.fulfill({
    json: { playbackUrl: "/private.m3u8?signature=fixture", posterUrl: "/private.jpg?signature=fixture" },
  }));
  await page.route("**/private.jpg?*", route => route.fulfill({ status: 204 }));
  const draft = await openEditor(page);
  await page.locator("#block-video").click();
  await page.locator("#media-browse").click();
  await page.getByRole("button", { name: "Choose video: Behind the scenes" }).click();
  await expect.poll(() => reads).toBe(1);
  await expect(page.locator("#post-publish")).toBeDisabled();
  await page.locator("#block-undo").click();
  await expect(page.locator("#video-jobs")).toBeHidden();
  await page.locator("#block-redo").click();
  await expect(page.locator("#video-job-list")).toContainText("Ready to preview and publish");
  const old = page.waitForResponse(response => response.url().endsWith("/videos/library-film"));
  release(); await old;
  await expect(page.locator("#post-publish")).toBeEnabled();
  await page.locator("#post-save").click();
  await expect(page.locator("#post-state")).toHaveText("Draft · Saved");
  expect(draft.blocks).toEqual([{ type: "video", videoId: "library-film" }]);
  expect(await page.evaluate(id => localStorage.getItem(`anya:publishing:videos:${id}`), id)).toBe("[]");
});

test("two placements share film readiness but renew and replace independently before explicit publication", async ({ page }) => {
  const first = { type: "video" as const, videoId: "original", caption: "Opening" };
  const second = { ...first, caption: "Closing" };
  const publications: number[] = [];
  let previews = 0;
  await page.addInitScript(() => { HTMLMediaElement.prototype.canPlayType = () => "probably"; });
  await page.route("**/api/admin/publishing/video-policy", route => route.fulfill({ json: { maxBytes: 100, contentTypes: ["video/mp4"] } }));
  await page.route("**/api/admin/publishing/media?*", route => route.fulfill({ json: { items: [{
    id: "replacement", kind: "video", label: "Other film", visibility: { draft: true }, usedIn: [], usageCount: 0,
  }], limit: 12, nextOffset: null } }));
  await page.route("**/api/admin/publishing/videos/*", route => route.fulfill({ json: {
    id: route.request().url().split("/").at(-1), status: "ready",
  } }));
  await page.route("**/api/admin/publishing/videos/*/preview", route => route.fulfill({ json: {
    playbackUrl: `/test-video-preview?renewal=${++previews}`,
  } }));
  await page.route("**/test-video-preview?*", route => route.fulfill({ status: 204 }));
  await page.route(`**/posts/${id}/publish`, route => {
    const { revision } = route.request().postDataJSON();
    publications.push(revision);
    return route.fulfill({ json: { id, revision: revision + 1, status: "published", mediaCleanupPending: true } });
  });
  const draft = await openEditor(page, [first, second]);
  await expect(page.locator("#video-job-list [data-progress]")).toHaveText("100% · Ready to preview and publish");
  await page.locator("#post-preview-toggle").click();
  const players = page.frameLocator("#post-preview iframe").locator("video");
  await expect(players.first()).toHaveAttribute("src", /renewal=1$/);
  await expect(players.last()).toHaveAttribute("src", /renewal=1$/);
  await page.frameLocator("#post-preview iframe").getByRole("button", { name: "Refresh private playback: Closing" }).click();
  await expect(players.last()).toHaveAttribute("src", /renewal=2$/);
  await expect(players.first()).toHaveAttribute("src", /renewal=1$/);
  await page.locator("#post-preview-toggle").click();
  await page.locator("#post-body figure").last().click();
  await page.locator("#media-replace").click();
  await page.locator("#media-browse").click();
  await page.getByRole("button", { name: "Choose video: Other film" }).click();
  await expect(page.locator("#video-job-list [data-progress]")).toHaveCount(2);
  await page.locator("#post-save").click();
  await expect(page.locator("#post-state")).toHaveText("Draft · Saved");
  expect(draft.blocks).toEqual([first, { ...second, videoId: "replacement" }]);
  expect(publications).toEqual([]);
  await page.locator("#post-publish").click();
  await page.locator("#post-publish-confirm").click();
  await expect(page.locator("#post-state")).toHaveText("Published · Saved");
  await expect(page.locator("#post-status")).toContainText("Published. Film cleanup is pending. Check Projects again shortly.");
  expect(publications).toEqual([draft.revision]);
  draft.revision++;
  await page.getByLabel("Title", { exact: true }).fill("Later private edit");
  await expect(page.locator("#post-status")).toContainText("Draft saved. Published version unchanged.");
  await expect(page.locator("#post-status")).toContainText("Film cleanup is pending. Check Projects again shortly.");
});

test("history restores a saved version privately and leaves publish explicit", async ({ page }) => {
  const draft = await openEditor(page);
  await page.getByLabel("Title", { exact: true }).fill("Later title");
  await page.locator("#post-save").click();
  await expect(page.locator("#post-state")).toHaveText("Draft · Saved");
  await page.route(`**/posts/${id}/history?before=1`, route => route.fulfill({ json: {
    versions: [{ revision: 0, title: "A working draft", savedAt: "2026-12-12T00:00:00Z" }], nextBefore: null,
  } }));
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**/posts/${id}/restore`, async route => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({ revision: 1, sourceRevision: 0 });
    await gate;
    draft.title = "A working draft"; draft.revision = 2;
    return route.fulfill({ json: draft });
  });
  await page.locator("#block-image").click();
  await page.getByRole("button", { name: "History", exact: true }).click();
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Restore revision 0" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#media-upload-panel")).toBeHidden();
  await expect(page.locator("#block-image")).toBeDisabled();
  release();
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue("A working draft");
  await expect(page.locator("#post-state")).toHaveText("Draft · Saved");
  expect(draft.revision).toBe(2);
});

test("editor deletion reviews the exact saved identity and cancels by keyboard without I/O at desktop and narrow widths", async ({ page }, info) => {
  const title = '<em>Private film</em> — ' + "A long exact title ".repeat(8);
  const draft = await openEditor(page, [], { title, slug: "private-film-" + "a".repeat(80), revision: 7 });
  const requests: string[] = [];
  page.on("request", request => { if (request.url().includes("/api/admin/publishing/")) requests.push(request.url()); });
  const remove = page.getByRole("button", { name: "Delete project", exact: true });
  const review = page.getByRole("dialog", { name: "Delete this project permanently?" });
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(remove).toBeEnabled();
    await page.screenshot({ path: info.outputPath(`editor-delete-${width}.png`), fullPage: true });
    await remove.focus(); await page.keyboard.press("Enter");
    await expect(page.locator("#post-delete-target")).toHaveText(`“${title}” · /work/${draft.slug} · Saved revision 7`);
    await expect(page.locator("#post-delete-target em")).toHaveCount(0);
    await expect(review).toContainText("You can’t undo this.");
    await expect(review).toContainText("Uploaded images and films stay in the library.");
    await expect(review.getByRole("button", { name: "Cancel" })).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await review.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`editor-delete-review-${width}.png`) });
    await page.keyboard.press("Tab");
    await expect(review.getByRole("button", { name: "Delete permanently" })).toBeFocused();
    await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Enter");
    await expect(review).toBeHidden(); await expect(remove).toBeFocused();
    await page.keyboard.press("Space"); await expect(review).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(review).toBeHidden(); await expect(remove).toBeFocused();
  }
  expect(requests).toEqual([]);
  await expect(page.getByLabel("Title", { exact: true })).toHaveValue(title);
  await expect(page.locator("#post-state")).toHaveText("Draft · Saved");
});

test("editor deletion waits for saved edits and film processing; published posts require explicit unpublish", async ({ page }) => {
  await page.route("**/api/admin/publishing/videos/processing-film", route => route.fulfill({ json: {
    id: "processing-film", status: "processing",
  } }));
  const draft = await openEditor(page, [{ type: "video", videoId: "processing-film" }]);
  await expect(page.locator("#post-delete")).toBeDisabled();
  await expect(page.locator("#post-delete-help")).toContainText("film processing");
  await expect(page.locator("#post-save")).toBeDisabled();

  draft.blocks = [];
  await page.reload();
  await expect(page.locator("#post-delete")).toBeEnabled();
  await page.getByLabel("Title", { exact: true }).fill("Unsaved title");
  await expect(page.locator("#post-delete")).toBeDisabled();
  await expect(page.locator("#post-delete-help")).toContainText("Save your changes");
  await page.locator("#post-save").click();
  await expect(page.locator("#post-delete")).toBeEnabled();
  expect(draft.revision).toBe(1);

  draft.status = "published";
  await page.reload();
  await expect(page.locator("#post-state")).toHaveText("Published · Saved");
  await expect(page.locator("#post-delete")).toBeHidden();
  await expect(page.locator("#post-unpublish")).toBeEnabled();
  await expect(page.locator("#post-delete-help")).toContainText("Unpublish this project before deleting");
  let unpublishes = 0;
  await page.route(`**/api/admin/publishing/posts/${id}/unpublish`, route => {
    unpublishes++;
    expect(route.request().postDataJSON()).toEqual({ revision: 1 });
    draft.status = "draft"; draft.revision = 2;
    return route.fulfill({ json: draft });
  });
  page.once("dialog", dialog => dialog.accept());
  await page.locator("#post-unpublish").click();
  await expect(page.locator("#post-delete")).toBeEnabled();
  await page.locator("#post-delete").click();
  await expect(page.locator("#post-delete-target")).toHaveText(`“Unsaved title” · /work/${draft.slug} · Saved revision 2`);
  await page.locator("#post-delete-cancel").click();
  expect(unpublishes).toBe(1);
});

test("confirmed editor deletion sends one revision-bound request, keeps uploads and exits without a save or leave prompt", async ({ page }) => {
  await page.route("**/api/admin/publishing/videos/retained-film", route => route.fulfill({ json: { id: "retained-film", status: "ready" } }));
  await page.route("**/api/admin/publishing/videos/retained-film/preview", route => route.fulfill({ json: { playbackUrl: "/unused-private.m3u8" } }));
  await page.route("**/api/admin/publishing/posts", route => route.fulfill({ json: { posts: [], mediaCleanupPending: false } }));
  const draft = await openEditor(page, [
    { type: "video", videoId: "retained-film" },
    { type: "image", assetId: "retained-image", alt: "Retained still." },
  ], { revision: 4 });
  await expect(page.locator("#post-delete")).toBeEnabled();
  const writes: [string, unknown][] = [];
  page.on("request", request => {
    if (request.url().includes("/api/") && !["GET", "HEAD"].includes(request.method())) {
      writes.push([new URL(request.url()).pathname, request.postDataJSON()]);
    }
  });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**/api/admin/publishing/posts/${id}/delete`, async route => {
    await gate; return route.fulfill({ json: { deletedId: id } });
  });
  const prompts: string[] = [];
  page.on("dialog", async dialog => { prompts.push(dialog.type()); await dialog.dismiss(); });
  await page.locator("#post-delete").click();
  await page.locator("#post-delete-confirm").click();
  await expect(page.locator("#post-delete-status")).toHaveText("Deleting project…");
  await expect(page.locator("#post-delete-confirm")).toBeDisabled();
  await expect(page.locator("#post-delete-cancel")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(page.locator("#post-delete-review")).toBeVisible();
  await page.locator("#post-delete-confirm").dispatchEvent("click");
  expect(writes).toEqual([[`/api/admin/publishing/posts/${id}/delete`, {
    revision: 4, slug: draft.slug, confirm: "delete-permanently",
  }]]);
  release();
  await expect(page).toHaveURL(/\/admin\/posts$/);
  await expect(page.getByRole("heading", { name: "Projects", exact: true })).toBeVisible();
  expect(prompts).toEqual([]);
  expect(writes).toHaveLength(1);
  await page.goBack();
  await expect(page).toHaveURL(/\/admin$/);
});

for (const failure of ["conflict", "denied", "lost response", "wrong ID"] as const) {
  test(`editor deletion ${failure} pauses editing and retries until the latest saved state is checked`, async ({ page }) => {
    await openEditor(page);
    let attempts = 0;
    await page.route(`**/api/admin/publishing/posts/${id}/delete`, route => {
      attempts++;
      if (failure === "lost response") return route.abort("failed");
      if (failure === "wrong ID") return route.fulfill({ json: { deletedId: "a-different-post" } });
      return route.fulfill({ status: failure === "denied" ? 403 : 409, json: { error: "Check the latest saved post." } });
    });
    await page.locator("#post-delete").click();
    await page.locator("#post-delete-confirm").click();
    await expect(page.locator("#post-delete-status")).toContainText(
      failure === "conflict" || failure === "denied" ? "Check the latest saved post." : "Deletion not confirmed.",
    );
    await expect(page.locator("#post-delete-confirm")).toBeDisabled();
    await expect(page.getByRole("button", { name: "Close", exact: true })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator("#post-delete-review")).toBeHidden();
    await expect(page.locator("#post-delete")).toBeDisabled();
    await expect(page.locator("#post-title")).toBeDisabled();
    await expect(page.locator("#post-save")).toBeDisabled();
    await expect(page.locator("#post-publish")).toBeDisabled();
    await expect(page.getByRole("textbox", { name: "Project body" })).toHaveJSProperty("isContentEditable", false);
    await expect(page.locator("#post-delete-recovery a")).toHaveAttribute("href", "/admin/posts");
    await expect(page.locator("#post-delete-recovery a")).toBeFocused();
    const writes: string[] = [];
    page.on("request", request => {
      if (request.url().includes("/api/") && request.method() !== "GET") writes.push(request.url());
    });
    await page.locator("#post-delete").dispatchEvent("click");
    for (const name of ["post-save", "post-publish", "post-unpublish"]) await page.locator(`#${name}`).dispatchEvent("click");
    await expect(page.locator("#post-delete-review")).toBeHidden();
    expect(attempts).toBe(1);
    expect(writes).toEqual([]);
  });
}

test("delete a named draft from Projects only after review; keep the live post", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  const draft = { id, title: "First cut", slug: "first-cut", categoryId: "film", revision: 0, status: "draft" };
  const live = { ...draft, id: "00000000-0000-4000-8000-000000000433", title: "Final", status: "published" };
  await mockSettings(page);
  await page.route("**/api/admin/publishing/posts", route => route.fulfill({ json: { posts: [draft, live], mediaCleanupPending: true } }));
  const writes: unknown[] = [];
  await page.route(`**/api/admin/publishing/posts/${id}/delete`, route => {
    writes.push([route.request().method(), route.request().postDataJSON()]);
    return route.fulfill({ json: { deletedId: id } });
  });
  await signIn(page);
  await page.goto("/admin/posts");
  const remove = page.getByRole("button", { name: "Delete “First cut”" });
  await expect(page.getByRole("button", { name: /^Delete/ })).toHaveCount(1);
  await remove.click();
  const review = page.getByRole("dialog", { name: "Delete this project permanently?" });
  await expect(review).toContainText("First cut");
  await expect(review).toContainText("/work/first-cut · Saved revision 0");
  await expect(review).toContainText("Uploaded images and films stay in the library");
  await expect(review.getByRole("button", { name: "Cancel" })).toBeFocused();
  expect(await review.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(remove).toBeFocused();
  expect(writes).toHaveLength(0);
  await remove.click();
  await review.getByRole("button", { name: "Delete permanently" }).click();
  await expect(review).toBeHidden();
  await expect(page.getByRole("link", { name: "First cut" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Final", exact: true })).toBeVisible();
  await expect(page.locator("#posts-status")).toContainText("Deleted “First cut”. 1 project. Film cleanup is pending.");
  expect(writes).toEqual([["POST", { revision: 0, slug: draft.slug, confirm: "delete-permanently" }]]);
});

test("a stale or unconfirmed deletion keeps the row and requires a fresh review", async ({ page }) => {
  await mockSettings(page);
  const draft = { id, title: "Private film", slug: "private-film", categoryId: "film", revision: 2, status: "draft" };
  await page.route("**/api/admin/publishing/posts", route => route.fulfill({ json: { posts: [draft] } }));
  let attempts = 0;
  await page.route(`**/api/admin/publishing/posts/${id}/delete`, route => ++attempts === 1
    ? route.fulfill({ status: 409, json: { error: "This post changed." } })
    : route.abort());
  await signIn(page);
  for (const expected of ["This post changed.", "Deletion not confirmed."]) {
    await page.goto("/admin/posts");
    await page.getByRole("button", { name: "Delete “Private film”" }).click();
    const review = page.getByRole("dialog");
    await review.getByRole("button", { name: "Delete permanently" }).click();
    await expect(review).toContainText(expected);
    await expect(review.getByRole("button", { name: "Delete permanently" })).toBeDisabled();
    await review.getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("link", { name: "Private film" })).toBeVisible();
    await expect(page.locator("#post-list")).toContainText("Reload to check this project.");
  }
  expect(attempts).toBe(2);
});

test("Media inspects saved uses and confirms removal of a single unused upload", async ({ page }, info) => {
  const path = "**/api/admin/publishing/uploads";
  const pdf = { id, kind: "pdf", label: "Previous résumé", createdAt: "2026-11-14T01:01:00Z", size: 32800,
    placements: 0, locations: [], pending: false, blocked: null };
  const film = { ...pdf, id: "held", kind: "video", label: "Final cut", placements: 1, blocked: "Used by posts or saved revisions",
    locations: [{ postId: id, title: "First cut", visibility: "history", revision: 3 }] };
  const writes: unknown[] = [];
  await page.route(`${path}?**`, route => route.fulfill({ json: { items: writes.length ? [film] : [film, pdf], more: false } }));
  for (const item of [film, pdf]) await page.route(`${path}/${item.id}?**`, route => route.fulfill({ json: item }));
  await page.route(`${path}/${id}/delete`, route => {
    writes.push(route.request().postDataJSON());
    return route.fulfill({ json: { deletedId: id, kind: "pdf" } });
  });
  await signIn(page);
  await page.getByRole("navigation", { name: "Workspace" }).getByRole("link", { name: "Media", exact: true }).click();
  await page.getByRole("button", { name: "Inspect Final cut" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("link", { name: "First cut · Saved history · Revision 3" })).toHaveAttribute("href", `/admin/posts/${id}`);
  await expect(dialog.getByRole("button", { name: "Delete file" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.screenshot({ path: info.outputPath("media.png") });
  await page.setViewportSize({ width: 320, height: 740 });
  const inspect = page.getByRole("button", { name: "Inspect Previous résumé" });
  await inspect.click();
  await expect(dialog.getByRole("link", { name: "Download PDF" })).toHaveAttribute("href", `/api/admin/publishing/uploads/${id}/pdf`);
  await dialog.getByRole("button", { name: "Delete file" }).click();
  await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await page.screenshot({ path: info.outputPath("media-confirm.png") });
  await page.keyboard.press("Escape");
  await expect(inspect).toBeFocused();
  expect(writes).toHaveLength(0);
  await inspect.click();
  await dialog.getByRole("button", { name: "Delete file" }).click();
  await dialog.getByRole("button", { name: "Delete permanently" }).click();
  await expect(page.locator("#upload-status")).toContainText("Deleted “Previous résumé”. Showing 1–1");
  expect(writes).toEqual([{ kind: "pdf", createdAt: pdf.createdAt, pending: false, confirm: "delete-permanently" }]);
});

test("CMS-029: Media separates protected uses, project placements and film readiness", async ({ page }) => {
  const api = "**/api/admin/publishing/uploads";
  const base = { createdAt: "2026-11-14T01:01:00Z", pending: false, placements: 0, locations: [] };
  const resume = { ...base, id, kind: "pdf", label: "Live résumé", blocked: "Current résumé" };
  const homepage = { ...base, id: `${id.slice(0, -1)}3`, kind: "homepage", label: "Saved still", blocked: "Used by a saved homepage revision" };
  const film = { ...base, id: "retiring-film", kind: "video", label: "Retiring film", blocked: "Public video link or retirement in progress", videoStatus: "published" };
  const placed = { ...base, id: "placed-film", kind: "video", label: "Placed film", placements: 8, blocked: "Used by posts or saved revisions",
    videoStatus: "processing", previewReady: true, usedInPublishedProject: true, locations: [
      { postId: id, title: "Earlier cut", visibility: "history", revision: 3 },
      { postId: id, title: "Current draft", visibility: "draft", revision: 4 },
    ] };
  const items = [resume, homepage, film, placed];
  await page.route(`${api}?**`, route => route.fulfill({ json: { items, more: false } }));
  for (const item of items) await page.route(`${api}/${item.id}?**`, route => route.fulfill({ json: item }));
  await page.route("**/api/admin/publishing/videos/*/preview", route => route.fulfill({ status: 503 }));
  await signIn(page);
  await page.goto("/admin/media");

  const dialog = page.getByRole("dialog");
  for (const [item, reason] of [[resume, "Current résumé"], [homepage, "Used by a saved homepage revision"],
    [film, "Film publication reference or retirement in progress"]] as const) {
    const inspect = page.getByRole("button", { name: `Inspect ${item.label}` });
    const row = page.locator("#upload-list li").filter({ has: inspect });
    await expect(row).toContainText(reason);
    await expect(row).not.toContainText(/No saved .*uses/);
    await inspect.click();
    await expect(dialog.getByRole("status")).toContainText(reason);
    await expect(dialog).not.toContainText(/No saved .*uses|Published film|Used on the live site/);
    await expect(dialog.getByRole("button", { name: "Delete file" })).toHaveCount(0);
    if (item === film) await expect(dialog.getByRole("status")).toContainText("Ready to preview and publish with a project");
    await dialog.getByRole("button", { name: "Close" }).click();
  }
  const inspectPlaced = page.getByRole("button", { name: "Inspect Placed film" });
  await expect(page.locator("#upload-list li").filter({ has: inspectPlaced })).toContainText("8 saved project uses");
  await inspectPlaced.click();
  await expect(dialog).toContainText("Showing 2 of 8 saved project uses.");
  await expect(dialog.getByRole("link", { name: "Earlier cut · Saved history · Revision 3" })).toBeVisible();
  await expect(dialog.getByRole("status")).toContainText("Used on the live site.");
  await expect(dialog.getByRole("status")).toContainText("Ready to preview. Film processing continues before publication.");
});

test("media browsing and revision operations are unavailable outside Anya's editor session", async ({ request }) => {
  const api = "/api/admin/publishing";
  for (const url of [`${api}/media?kind=image`, `${api}/posts/${id}/history`, `${api}/uploads`, `${api}/uploads/${id}/pdf`]) {
    expect((await request.get(url)).status()).toBe(401);
  }
  for (const url of [`${api}/posts/${id}/restore`, `${api}/posts/${id}/delete`, `${api}/uploads/${id}/delete`]) {
    const data = { revision: 2, sourceRevision: 0 };
    expect((await request.post(url, { data, headers: { Origin: "http://127.0.0.1:4322" } })).status()).toBe(401);
    expect((await request.post(url, { data, headers: { Origin: "https://other.example" } })).status()).toBe(403);
  }
});

test.describe("touch block commands", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test("touch selection keeps the query selection and cancellation creates no extra block", async ({ page }) => {
    await openEditor(page);
    const body = page.getByRole("textbox", { name: "Project body" });
    await body.tap(); await page.keyboard.type("/h2");
    await page.getByRole("option", { name: "Heading (H2)", exact: true }).tap();
    await expect(page.locator('#post-body [data-content-type="heading"]')).toHaveCount(1);
    await expect(page.locator('#post-body [data-content-type="heading"] h2')).toHaveCSS("font-size", "24px");
    await page.keyboard.type("/image");
    const menu = page.getByRole("listbox", { name: "Block commands" });
    await expect(menu).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await mkdir(".impeccable/review", { recursive: true });
    await page.screenshot({ path: ".impeccable/review/post-commands-mobile.png", style: "astro-dev-toolbar {display:none!important}" });
    await page.getByRole("option", { name: "Image", exact: true }).tap();
    await expect(page.locator("#media-upload-panel")).toBeVisible();
    await page.getByRole("button", { name: "Close", exact: true }).tap();
    await expect(page.locator("#post-body .bn-block-content")).toHaveCount(1);
    await expect(body).toHaveText("");
    await expect(page.getByRole("button", { name: "Save draft", exact: true })).toBeDisabled();
  });
});
