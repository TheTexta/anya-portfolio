import { test, expect } from "@playwright/test";

test("real Astro Node HTTP accepts an authenticated zero-byte POST stream and rejects nonempty bodies", async ({ request }) => {
  const path = "/api/internal/video-retirements";
  const headers = { Authorization: `Bearer ${"1a".repeat(32)}` };
  const response = await request.post(path, { headers, maxRedirects: 0 });
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ attempted: 0, retired: 0, failed: 0, mediaCleanupPending: false });
  expect((await request.post(path, { headers, data: "x" })).status()).toBe(400);
});

test("a scheduler-style bearer header never replaces editor membership or Origin checks", async ({ request }) => {
  const headers = { Authorization: `Bearer ${"1a".repeat(32)}` };
  for (const action of ["reconcile", "posts/id/publish", "posts/id/unpublish"]) {
    const path = `/api/admin/publishing/${action}`;
    const signedOut = await request.post(path, { headers: { ...headers, Origin: "http://127.0.0.1:4322" } });
    expect(signedOut.status()).toBe(401);
    const crossOrigin = await request.post(path, { headers: { ...headers, Origin: "https://evil.example.test" } });
    expect(crossOrigin.status()).toBe(403);
    const noOrigin = await request.post(path, { headers });
    expect(noOrigin.status()).toBe(403);
  }
});
