import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";
import { inspectUploads, type Upload } from "../src/lib/publishing/uploads.server";

test("Media search follows the private upload catalogue with a bounded continuation", async () => {
  const item: Upload = {
    id: "00000000-0000-4000-8000-000000000480", kind: "image", label: "Still from production",
    createdAt: "2026-12-01T00:00:00Z", size: 1024, dimensions: "32 × 32",
    placements: 0, locations: [], pending: false, blocked: null,
  };
  const uploads = Array.from({ length: 107 }, (_, i) => ({
    ...item, id: `upload-${i}`, locations: i === 104
      ? [{ title: "Anya’s first cut", postId: "project", visibility: "draft", revision: 2 }]
      : [],
  }));
  const offsets: number[] = [];
  const client = createClient("http://127.0.0.1", "synthetic-test", {
    auth: { persistSession: false },
    global: { fetch: async (url, init) => {
      assert.equal(new URL(String(url)).pathname, "/rest/v1/rpc/anya_inspect_uploads");
      const { p_kind, p_offset } = JSON.parse(String(init?.body));
      assert.equal(p_kind, "image");
      offsets.push(p_offset);
      return Response.json(uploads.slice(p_offset, p_offset + 13));
    } },
  });
  const first = await inspectUploads(client, new URLSearchParams({ kind: "image", q: "  FIRST CUT " }));
  assert.deepEqual(first, { items: [], more: true, nextOffset: 96 });
  assert.deepEqual(offsets, [0, 12, 24, 36, 48, 60, 72, 84]);
  const later = await inspectUploads(client, new URLSearchParams({ kind: "image", q: "first cut", offset: "96" }));
  assert.deepEqual(later, { items: [uploads[104]], more: false, nextOffset: null });
});
