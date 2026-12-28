import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { resumePdf } from "../fixtures/resume";

test("ACCESS-019: homepage checks the published résumé without transferring any PDF bytes", async ({ request }) => {
  const state = "http://127.0.0.1:54329/__state";
  const counters = async () => (await request.post(state, { data: {} })).json();
  const before = await counters();
  try {
    await request.post(state, { data: { hasResume: true, resumeRead: "verified" } });
    const available = await request.get("/");
    expect(available.status()).toBe(200);
    const markup = await available.text();
    expect(markup).toContain('href="/resume"');
    expect(markup).not.toMatch(/work\/resumes|local-test-private|local-test-service/);
    expect(await counters()).toMatchObject({ resumeHeads: before.resumeHeads + 1, resumeGets: before.resumeGets });

    await request.post(state, { data: { resumeRead: "missing" } });
    const missing = await request.get("/");
    expect(missing.status()).toBe(200);
    expect(await missing.text()).not.toContain('href="/resume"');
    expect(await counters()).toMatchObject({ resumeHeads: before.resumeHeads + 2, resumeGets: before.resumeGets });

    await request.post(state, { data: { hasResume: false } });
    const withdrawn = await request.get("/");
    expect(await withdrawn.text()).not.toContain('href="/resume"');
    expect(await counters()).toMatchObject({ resumeHeads: before.resumeHeads + 2, resumeGets: before.resumeGets });
    const denied = await request.get("http://127.0.0.1:54329/rest/v1/anya_work_resume", {
      headers: { authorization: "Bearer local-test-anon" },
    });
    expect(denied.status()).toBe(403);
  } finally {
    await request.post(state, { data: { hasResume: false, resumeRead: "verified" } });
  }
});

test("RESUME-001/002/005: verified attachment, delivery failure, Retry and withdrawal", async ({ page, request }) => {
  const state = "http://127.0.0.1:54329/__state";
  try {
    await request.post(state, { data: { hasResume: true, resumeRead: "verified" } });
    for (const path of ["/resume", "/api/publishing/resume"]) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status()).toBe(200);
      expect(response.headers()).toMatchObject({
        "cache-control": "private, no-store",
        "content-disposition": 'attachment; filename="Anya-Kasuri-Resume.pdf"',
        "content-length": String(resumePdf.length),
        "content-type": "application/pdf",
        "x-content-type-options": "nosniff",
        "content-security-policy": "sandbox; default-src 'none'",
      });
      expect(await response.body()).toEqual(resumePdf);
    }

    await request.post(state, { data: { resumeRead: "corrupt" } });
    const apiFailure = await request.get("/api/publishing/resume");
    expect(apiFailure.status()).toBe(503);
    expect(apiFailure.headers()["cache-control"]).toBe("private, no-store");
    expect(await apiFailure.json()).toEqual({ error: "The stored file could not be verified." });
    const failure = await page.goto("/resume");
    expect(failure?.status()).toBe(503);
    expect(failure?.headers()["cache-control"]).toContain("no-store");
    await expect(page.getByText("The résumé is temporarily unavailable.", { exact: false })).toBeVisible();
    const retry = page.getByRole("link", { name: "Retry" });
    const contact = page.getByRole("link", { name: "Contact", exact: true });
    await expect(retry).toHaveAttribute("href", "/resume");
    await expect(contact).toHaveAttribute("href", "/#contact");
    for (const link of [retry, contact]) {
      expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
    await page.keyboard.press("Tab");
    await expect(retry).toBeFocused();
    await expect(retry).toHaveCSS("outline-width", "2px");
    await expect(retry).toHaveCSS("outline-style", "solid");

    await request.post(state, { data: { resumeRead: "verified" } });
    const [download] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("Enter")]);
    expect(download.suggestedFilename()).toBe("Anya-Kasuri-Resume.pdf");
    expect(await readFile(await download.path())).toEqual(resumePdf);

    for (const resumeRead of ["withdraw", "withdraw-corrupt"]) {
      await request.post(state, { data: { hasResume: true, resumeRead } });
      const withdrawn = await page.goto("/resume");
      expect(withdrawn?.status()).toBe(404);
      await expect(page.getByText("A résumé hasn’t been published yet.", { exact: true })).toBeVisible();
      await expect(retry).toHaveCount(0);
    }
    await contact.click();
    await expect(page).toHaveURL("/#contact");
    await expect(page.locator('#contact a[href="/resume"]')).toHaveCount(0);
  } finally {
    await request.post(state, { data: { hasResume: false, resumeRead: "verified" } });
  }
});
