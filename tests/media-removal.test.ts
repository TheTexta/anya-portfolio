import assert from "node:assert/strict";
import { test } from "node:test";
import { DeleteObjectCommand, HeadBucketCommand, HeadObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { SupabaseClient } from "@supabase/supabase-js";
import { deleteUpload } from "../src/lib/publishing/uploads.server";

const id = "00000000-0000-4000-8000-000000000321";
const createdAt = "2026-12-01T00:00:00+00:00";
const input = { kind: "image", confirm: "delete-permanently", createdAt, pending: false };
const hash = "a".repeat(64);

function fixture(kind: string) {
  const row = { id, kind, createdAt, pending: false, blocked: null, placements: 0 };
  let finished = false, conflict = false;
  let inventory: unknown;
  const client = { rpc: async (name: string, args: { p_inventory?: unknown }) => {
    if (name === "anya_inspect_uploads") return { data: [{ ...row }] };
    if (name === "anya_reserve_removal") {
      if (conflict) return { error: { code: "PT409" } };
      row.pending = true;
      inventory ??= args.p_inventory;
      return { data: { id, kind, inventory } };
    }
    assert.equal(name, "anya_finish_removal");
    finished = true;
    return { data: id };
  } } as unknown as SupabaseClient;
  return { client, row, conflict: (value: boolean) => { conflict = value; }, finished: () => finished };
}

test("only remove the reserved private original and preview; resume partial cleanup after a lost response", async t => {
  Object.assign(process.env, {
    R2_ACCOUNT_ID: "test", R2_ACCESS_KEY_ID: "test", R2_SECRET_ACCESS_KEY: "test",
    R2_STAGING_BUCKET: "anya-portfolio-staging", R2_PUBLISHED_BUCKET: "anya-portfolio",
  });
  const f = fixture("image");
  process.env.CMS_MEDIA_DELETE_ENABLED = "false";
  await assert.rejects(deleteUpload(f.client, id, input), { status: 403 });
  process.env.CMS_MEDIA_DELETE_ENABLED = "true";
  const keys = [`work/images/${id}.webp`, `work/originals/${id}`];
  const files = new Set([...keys, "work/originals/other"]);
  const deleted: string[] = [];
  let replaced = false;
  let wildcard = true;
  t.mock.method(S3Client.prototype, "send", async (command: HeadBucketCommand | HeadObjectCommand | DeleteObjectCommand) => {
    assert.equal(command.input.Bucket, "anya-portfolio-staging");
    if (command instanceof HeadBucketCommand) return {};
    const key = command.input.Key!;
    if (command instanceof HeadObjectCommand) {
      if (!files.has(key)) throw Object.assign(new Error(), { name: "NotFound", $metadata: { httpStatusCode: 404 } });
      return { ETag: wildcard ? "*" : replaced ? '"replaced"' : `"${key}"`, ContentLength: 100, Metadata: { sha256: hash } };
    }
    assert.ok(command instanceof DeleteObjectCommand);
    assert.equal(command.input.IfMatch, `"${key}"`);
    assert.ok(files.delete(key)); deleted.push(key);
    if (deleted.length === 1) throw new Error("Lost acknowledgement");
    return {};
  });
  await assert.rejects(deleteUpload(f.client, id, { ...input, confirm: false }), { status: 400 });
  await assert.rejects(deleteUpload(f.client, id, input), { status: 409 });
  assert.equal(f.row.pending, false);
  wildcard = false;
  f.conflict(true);
  await assert.rejects(deleteUpload(f.client, id, input), { status: 409 });
  assert.deepEqual(deleted, []);
  f.conflict(false);
  await assert.rejects(deleteUpload(f.client, id, input), { status: 503 });
  assert.equal(f.row.pending, true);
  assert.equal(f.finished(), false);
  await assert.rejects(deleteUpload(f.client, id, input), { status: 409 });
  replaced = true;
  await assert.rejects(deleteUpload(f.client, id, { ...input, pending: true }), { status: 503 });
  replaced = false;
  process.env.R2_ACCOUNT_ID = "other";
  await assert.rejects(deleteUpload(f.client, id, { ...input, pending: true }), { status: 503 });
  process.env.R2_ACCOUNT_ID = "test";
  assert.deepEqual(deleted, [keys[0]]);
  assert.deepEqual(await deleteUpload(f.client, id, { ...input, pending: true }), { deletedId: id, kind: "image" });
  assert.deepEqual(deleted, keys);
  assert.deepEqual([...files], ["work/originals/other"]);
  assert.equal(f.finished(), true);
});

test("film deletion requires private readiness, complete reference evidence and exact service acknowledgement", async t => {
  Object.assign(process.env, { CMS_MEDIA_DELETE_ENABLED: "true", ANYA_VIDEO_API_URL: "https://video.example.test", ANYA_VIDEO_API_TOKEN: "test" });
  const f = fixture("video");
  let details: object = {};
  let eligible = false;
  let status = 200;
  let attempts = 0;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (init.method === "GET") return url.endsWith("/delete-unused")
      ? Response.json({ id, eligible }, { status }) : Response.json({ id, ...details });
    assert.equal(url, `https://video.example.test/videos/${id}/delete-unused`);
    assert.equal(f.row.pending, true);
    return Response.json({ deletedId: ++attempts === 1 ? "other" : id });
  });
  const remove = () => deleteUpload(f.client, id, { ...input, kind: "video", pending: f.row.pending });
  for (details of [{ status: "ready" }, { status: "ready", references: ["still-live"] }, { status: "processing" }, { status: "published" }]) {
    await assert.rejects(remove(), { status: 409 });
  }
  assert.equal(attempts, 0);
  details = { status: "ready", references: [] };
  await assert.rejects(remove(), { status: 409 });
  assert.equal(f.row.pending, false);
  eligible = true;
  status = 202;
  await assert.rejects(remove(), { status: 409 });
  assert.equal(f.row.pending, false);
  status = 200;
  await assert.rejects(remove(), { status: 503 });
  assert.equal(f.finished(), false);
  assert.deepEqual(await remove(), { deletedId: id, kind: "video" });
  assert.equal(f.finished(), true);
});
