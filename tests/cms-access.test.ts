import assert from "node:assert/strict";
import test from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { verifyEditor } from "../src/lib/cms/access.server";
import { HttpError } from "../src/lib/cms/http.server";
import { describeDraft } from "../src/scripts/publishing-review";
import { progressValue } from "../src/lib/shared-cms/core";

test("verified user shadow access never widens or revokes Anya's existing membership", async () => {
  const previous = process.env.CMS_ACCESS_MODE;
  const originalWarn = console.warn;
  const warnings: unknown[][] = [];
  console.warn = (...args) => { warnings.push(args); };
  let verified = true, legacy = true, shared: unknown = false, failed = false;
  const calls: unknown[] = [];
  const user = { id: "synthetic-user" };
  const client = {
    auth: { getUser: async () => { calls.push("getUser"); return { data: { user: verified ? user : null }, error: null }; } },
    rpc: async (name: string, args?: unknown) => {
      calls.push([name, args]);
      if (name === "anya_is_editor") return { data: legacy, error: null };
      assert.equal(name, "cms_has_access"); assert.deepEqual(args, { p_project: "anya" });
      if (failed) throw new Error("Never log this synthetic upstream detail");
      return { data: shared, error: null };
    },
  } as unknown as SupabaseClient;
  const denied = (status: number) => (error: unknown) => error instanceof HttpError && error.status === status;
  try {
    delete process.env.CMS_ACCESS_MODE;
    assert.equal(await verifyEditor(client), user);
    assert.equal(calls.length, 2);
    process.env.CMS_ACCESS_MODE = "shadow"; calls.length = 0;
    assert.equal(await verifyEditor(client), user);
    assert.deepEqual(calls, ["getUser", ["anya_is_editor", undefined], ["cms_has_access", { p_project: "anya" }]]);
    assert.deepEqual(warnings.pop(), ["CMS membership", "anya", "mismatch"]);
    failed = true;
    assert.equal(await verifyEditor(client), user);
    assert.deepEqual(warnings.pop(), ["CMS membership", "anya", "unavailable"]);
    failed = false; shared = true; legacy = false;
    await assert.rejects(verifyEditor(client), denied(403));
    verified = false; calls.length = 0;
    await assert.rejects(verifyEditor(client), denied(401));
    assert.deepEqual(calls, ["getUser"]);
    verified = true; legacy = true; process.env.CMS_ACCESS_MODE = "shared";
    await assert.rejects(verifyEditor(client), denied(503));
  } finally {
    console.warn = originalWarn;
    if (previous === undefined) delete process.env.CMS_ACCESS_MODE; else process.env.CMS_ACCESS_MODE = previous;
  }
});

test("revision comparisons include ordered content and destinations, not signed delivery URLs", () => {
  const result = describeDraft({
    title: "<unsafe text>", categoryId: "film", blocks: [
      { type: "paragraph", text: "Watch", links: [{ start: 0, end: 5, href: "https://example.test/credits" }] },
      { type: "image", assetId: "image-id", alt: "On set", caption: "Day one", url: "https://private.test/?secret" },
      { type: "video", videoId: "film-id", playbackUrl: "https://private.test/?secret" },
    ],
  }, id => id || "None");
  assert.match(result, /1\. paragraph/);
  assert.match(result, /Watch → https:\/\/example.test\/credits/);
  assert.match(result, /2\. image\nimage-id\nDescription: On set\nCaption: Day one/);
  assert.match(result, /3\. video\nfilm-id/);
  assert.ok(!result.includes("secret"));
  assert.equal(progressValue(101.5), 100);
  assert.equal(progressValue(NaN), undefined);
});
