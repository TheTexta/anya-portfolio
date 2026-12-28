import {expect, test} from "@playwright/test";
import {resumePdf} from "../fixtures/resume";
import {automaticBiographyUrl} from "../../src/lib/cms/biography-links";
import type {PortfolioRecord} from "../../src/lib/cms/content";
import {DEFAULT_CATEGORIES} from "../../src/lib/publishing/categories";

const homepage = "/api/admin/homepage";
const backend = "http://127.0.0.1:54329";

test("CMS-015: biography review shows changed and automatic destinations and withdrawn projects before publishing", async ({page, request, baseURL}) => {
  await request.post(`${backend}/__reset`, {data:{}});
  await request.post(`${backend}/__state`, {data:{longIndex:true}});
  await page.goto("/admin");
  await page.getByLabel("Email", {exact:true}).fill("anya@example.test");
  await page.getByLabel("Password", {exact:true}).fill("test-password");
  await page.getByRole("button", {name:"Sign in",exact:true}).click();
  await expect(page.getByRole("textbox", {name:"Biography"})).toBeVisible();
  const origin = new URL(baseURL!).origin;
  const {draft}: {draft: PortfolioRecord} = await (await page.request.get(homepage)).json();
  const [automatic, custom, withdrawn] = draft.document.links;
  const document = {
    ...draft.document,
    links: [
      {...automatic, href:automaticBiographyUrl(DEFAULT_CATEGORIES[2].id)},
      {...custom, href:"https://example.test/new-project"},
      {...withdrawn, href:`${origin}/work/broadcast`},
    ],
  };
  const saved = await page.request.post(homepage, {
    headers:{Origin:origin}, data:{action:"save", revision:draft.revision, document},
  });
  expect(saved.status()).toBe(200);
  await page.reload();
  await expect(page.locator("#publish")).toBeEnabled();
  await request.post(`${backend}/__state`, {data:{withdrawn:["broadcast"]}});
  const review = page.getByRole("dialog", {name:"Review homepage changes"});
  await page.locator("#publish").click();
  const destination = (phrase: string) => review.locator("dl > div").filter({hasText:phrase}).locator("dd");
  await expect(destination("TVM President.")).toContainText(/Automatic.*Film 0.*\/work\/film-0/);
  await expect(destination("Post-Credits Editor-in-Chief.")).toContainText(/Changed from.*Screen test.*https:\/\/example.test\/new-project/);
  await expect(destination("MWS Social media manager.")).toContainText(/Unavailable.*\/work\/broadcast.*plain text/);
  await review.getByRole("button", {name:"Publish changes"}).click();
  await expect(page.locator("#editor-status")).toContainText("Published.");
  await page.goto("/");
  const biography = page.locator(".biography");
  await expect(biography.getByRole("link", {name:"TVM President."})).toHaveAttribute("href", "/work/film-0");
  await expect(biography.getByRole("link", {name:"Post-Credits Editor-in-Chief."})).toHaveAttribute("href", "https://example.test/new-project");
  await expect(biography.getByRole("link", {name:"MWS Social media manager."})).toHaveCount(0);
  await expect(biography).toContainText("MWS Social media manager.");
  await request.post(`${backend}/__reset`, {data:{}});
});

test("CMS-013: recover an unreadable newest draft without overwriting a concurrent save", async ({page, request}) => {
  await request.post(`${backend}/__reset`, {data:{}});
  await page.goto("/admin");
  await page.getByLabel("Email", {exact:true}).fill("anya@example.test");
  await page.getByLabel("Password", {exact:true}).fill("test-password");
  await page.getByRole("button", {name:"Sign in",exact:true}).click();
  await expect(page.getByRole("textbox", {name:"Biography"})).toBeVisible();
  await request.post(`${backend}/__state`, {data:{homepageHistoryCount:3, unreadableHomepageRevision:3}});
  await page.reload();
  await expect(page.locator("#editor-status")).toContainText("could not load");
  const open = page.getByRole("button", {name:"History",exact:true});
  await expect(open).toBeEnabled();
  await open.click();
  const dialog = page.getByRole("dialog",{name:"Homepage history"});
  const restore = dialog.getByRole("button",{name:"Restore as draft"});
  await expect(dialog.locator("#homepage-history-status")).toContainText("could not be read");
  await expect(restore).toBeDisabled();
  await expect(dialog.getByRole("button",{name:"Download current copy"})).toBeHidden();
  await dialog.getByLabel("Saved revision").selectOption("1");
  await expect(dialog.locator("#homepage-history-selected")).toContainText("Private homepage revision 1.");
  await request.post(`${backend}/__state`, {data:{homepageHistoryCount:1, unreadableHomepageRevision:4}});
  await restore.click();
  await expect(dialog.locator("#homepage-history-status")).toContainText("changed in another tab");
  await page.keyboard.press("Escape");
  await open.click();
  await dialog.getByLabel("Saved revision").selectOption("1");
  await restore.click();
  await expect(page.getByRole("textbox", {name:"Biography"})).toHaveText("Private homepage revision 1.");
  await expect(page.locator("#homepage-revisions")).toContainText("Saved draft revision 5");
  expect(await (await request.get("/")).text()).not.toContain("Private homepage revision");
  await request.post(`${backend}/__reset`, {data:{}});
});

test("CMS-013: homepage history pages metadata and a bad revision does not block comparing or restoring an older one", async ({page, request}) => {
  await request.post(`${backend}/__reset`, {data:{}});
  await page.goto("/admin");
  await page.getByLabel("Email", {exact:true}).fill("anya@example.test");
  await page.getByLabel("Password", {exact:true}).fill("test-password");
  await page.getByRole("button", {name:"Sign in",exact:true}).click();
  await expect(page.getByRole("textbox", {name:"Biography"})).toBeVisible();
  await request.post(`${backend}/__state`, {data:{homepageHistoryCount:22, unreadableHomepageRevision:18}});
  await page.reload();
  const biography = page.getByRole("textbox", {name:"Biography"});
  await expect(biography).toHaveText("Private homepage revision 22.");
  const listing = await page.request.get(`${homepage}?history=1`);
  expect(listing.status()).toBe(200);
  const first = await listing.json();
  expect(first.versions).toHaveLength(20);
  expect(first.versions.every((item: object) => !("document" in item))).toBe(true);
  expect(first.nextBefore).toBe(3);
  expect((await page.request.get(`${homepage}?history=1&before=abc`)).status()).toBe(400);
  expect((await page.request.get(`${homepage}?history=1&revision=99`)).status()).toBe(404);
  const denied = await request.get(`${homepage}?history=1&revision=1`);
  expect(denied.status()).toBe(401);
  expect(denied.headers()["cache-control"]).toContain("no-store");
  await page.getByRole("button", {name:"History", exact:true}).click();
  const history = page.getByRole("dialog", {name:"Homepage history"});
  const versions = history.getByLabel("Saved revision");
  const restore = history.getByRole("button", {name:"Restore as draft"});
  await expect(versions.locator("option")).toHaveCount(20);
  await versions.selectOption("18");
  await expect(history.locator("#homepage-history-status")).toContainText("This saved revision could not be read");
  await expect(restore).toBeDisabled();
  await history.getByRole("button", {name:"Older versions"}).click();
  await expect(versions.locator("option")).toHaveCount(23);
  await versions.selectOption("1");
  await expect(history.locator("#homepage-history-selected")).toHaveText(/Private homepage revision 1\./);
  await expect(history.locator("#homepage-history-current")).toHaveText(/Private homepage revision 22\./);
  await restore.click();
  await expect(biography).toHaveText("Private homepage revision 1.");
  expect(await (await request.get("/")).text()).not.toContain("Private homepage revision");
  await request.post(`${backend}/__reset`, {data:{}});
});

test("CMS-015: homepage review uses current published placements and rejects a change before confirmation", async ({page, request}) => {
  await request.post(`${backend}/__reset`, {data:{}});
  expect((await request.get(`${homepage}?review=1`)).status()).toBe(401);
  await page.goto("/admin");
  await page.getByLabel("Email", {exact:true}).fill("anya@example.test");
  await page.getByLabel("Password", {exact:true}).fill("test-password");
  await page.getByRole("button", {name:"Sign in",exact:true}).click();
  await expect(page.locator("#placement-status-0")).toContainText("Campus broadcast");
  await page.getByLabel("Placement label 2 (optional)").fill("Private reviewed label");

  await request.post(`${backend}/__state`, {data:{withdrawn:["broadcast"]}});
  const review = page.getByRole("dialog", {name:"Review homepage changes"});
  const confirm = review.getByRole("button", {name:"Publish changes"});
  await page.locator("#publish").click();
  await expect(review).toContainText("Selected work: Screen test (Private reviewed label) leads");
  await request.post(`${backend}/__state`, {data:{withdrawn:["broadcast","screen-test"]}});
  await confirm.click();
  await expect(review.getByRole("alert")).toContainText("Published projects changed");
  await expect(confirm).toBeDisabled();
  const saved = await (await page.request.get(homepage)).json();
  expect(saved.draft.document.caseStudies[1].label).toBe("Private reviewed label");
  expect(saved.published.document.caseStudies[1].label).not.toBe("Private reviewed label");
  expect(await (await request.get("/")).text()).not.toContain("Private reviewed label");

  await review.getByRole("button", {name:"Cancel"}).click();
  await page.locator("#publish").click();
  await expect(review).toContainText(/Selected work: Audience stories .* leads/);
  await confirm.click();
  await expect(page.locator("#editor-status")).toContainText("Published.");
  expect((await (await page.request.get(homepage)).json()).published.document.caseStudies[1].label).toBe("Private reviewed label");
});

test("CMS-013/020/022: only reviewed Contact follows the PDF, even with conflicting editors and failed uploads", async ({page, request, baseURL}) => {
  await request.post(`${backend}/__reset`, {data:{}});
  const headers = {Origin:new URL(baseURL!).origin};
  for (const path of [homepage, `${homepage}?history=1`]) {
    const denied = await request.get(path);
    expect(denied.status()).toBe(401);
    expect(denied.headers()["cache-control"]).toContain("no-store");
  }
  await page.goto("/admin");
  await page.getByLabel("Email", {exact:true}).fill("anya@example.test");
  await page.getByLabel("Password", {exact:true}).fill("test-password");
  await page.getByRole("button", {name:"Sign in",exact:true}).click();
  await expect(page.locator(".ProseMirror").first()).toBeVisible();
  const api = page.request;
  const live = async () => (await request.get("/")).text();
  const {draft, published} = await (await api.get(homepage)).json();
  const secret = "Private draft retained after withdrawal";
  const document = {...draft.document, links:[], segments:[{text:secret}]};
  const data = {action:"save",revision:draft.revision,document};
  expect((await api.post(homepage,{headers:{Origin:"https://other.example.test"},data})).status()).toBe(403);
  const save = await api.post(homepage,{headers,data});
  expect(save.ok()).toBeTruthy();
  const saved = await save.json();
  expect(saved.published).toEqual(published);
  expect((await api.post(homepage,{headers,data})).status()).toBe(409);
  const contact = {...draft.document.contact, message:"Review my résumé, email me or connect on LinkedIn."};
  const file = {name:"private.pdf",mimeType:"application/pdf",buffer:resumePdf};
  const multipart = {action:"resume",file,revision:String(saved.draft.revision),
    publishedRevision:String(published.revision),contact:JSON.stringify(contact)};
  const send = () => api.post(homepage,{headers,multipart});
  await request.post(`${backend}/__state`,{data:{failResumeUpload:true}});
  expect((await send()).ok()).toBeFalsy();
  expect((await (await api.get(homepage)).json()).published).toEqual(published);
  expect((await request.get("/resume")).status()).toBe(404);
  await request.post(`${backend}/__state`,{data:{failResumeUpload:false}});
  const first = await send();
  expect(first.ok()).toBeTruthy();
  const state = await first.json();
  expect(state.draft.document.segments).toEqual(document.segments);
  expect(state.published.document.segments).toEqual(published.document.segments);
  expect(state.published.document.contact).toEqual(contact);
  const html = await live();
  expect(html).toContain('href="/resume"');
  expect(html).not.toContain(secret);
  expect(await (await request.get("/resume")).body()).toEqual(resumePdf);
  expect((await send()).status()).toBe(409);
  expect((await api.post("/api/admin/publishing/resume",{headers,multipart:{file}})).status()).toBe(409);
  const withdraw = await api.post(homepage,{headers,multipart:{
    action:"withdraw",revision:String(state.draft.revision),publishedRevision:String(state.published.revision),
    contact:JSON.stringify({...contact,message:"Send email or connect on LinkedIn."}),
  }});
  expect(withdraw.ok()).toBeTruthy();
  expect((await withdraw.json()).draft.document.segments).toEqual(document.segments);
  for (const path of ["/resume","/api/publishing/resume"]) expect((await request.get(path)).status()).toBe(404);
  const result = await live();
  expect(result).not.toContain(secret);
  expect(result).not.toContain('href="/resume"');
  await request.post(`${backend}/__reset`,{data:{}});
});
