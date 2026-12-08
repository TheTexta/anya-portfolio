import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { test, mock } from "node:test";
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { readAsset, uploadAsset } from "../src/lib/publishing/storage.server";

type Asset = { id: string; kind: string; storage_key: string; size: number; sha256: string };
function fixture() {
  Object.assign(process.env, {
    NODE_ENV: "test", R2_ACCOUNT_ID: "local", R2_ACCESS_KEY_ID: "local", R2_SECRET_ACCESS_KEY: "local",
    R2_STAGING_BUCKET: "private-work", R2_PUBLISHED_BUCKET: "published-homepage",
  });
  delete process.env.ANYA_PUBLISHING_LOCAL_S3_ENDPOINT;
  const objects = new Map<string, Buffer>();
  const rows: Asset[] = [];
  let corrupt = false;
  mock.method(S3Client.prototype, "send", async (command: unknown) => {
    if (command instanceof PutObjectCommand) {
      assert.equal(command.input.Bucket, "private-work");
      assert.equal(command.input.CacheControl, "private, no-store");
      const bytes = Buffer.from(command.input.Body as Uint8Array);
      assert.equal(command.input.Metadata!.sha256, createHash("sha256").update(bytes).digest("hex"));
      objects.set(command.input.Key!, bytes);
      return {};
    }
    if (command instanceof HeadObjectCommand) return { ContentLength: objects.get(command.input.Key!)?.length };
    if (command instanceof GetObjectCommand) {
      const bytes = objects.get(command.input.Key!);
      if (!bytes) throw new Error("Fixture object missing");
      return { Body: Readable.from([corrupt ? Buffer.alloc(bytes.length) : bytes]) };
    }
    throw new Error("No external network access allowed");
  });
  const client = { from: (table: string) => {
    assert.equal(table, "anya_work_assets");
    return {
      insert: async (row: Asset) => { rows.push(row); return { error: null }; },
      select: () => {
        const filters: [string, unknown][] = [];
        const query = {
          eq: (column: string, value: unknown) => { filters.push([column, value]); return query; },
          maybeSingle: async () => ({ data: rows.find((row) => filters.every(([column, value]) => row[column as keyof Asset] === value)) || null, error: null }),
        };
        return query;
      },
    };
  } } as unknown as SupabaseClient;
  return { client, objects, rows, corrupt: () => { corrupt = true; } };
}

test("work images preserve private originals and register only verified normalized WebP; resume preserves exact PDF", async () => {
  const f = fixture();
  try {
    const original = await sharp({ create: { width: 80, height: 40, channels: 3, background: "white" } }).png().toBuffer();
    const uploaded = await uploadAsset(f.client, "editor", new File([new Uint8Array(original)], "still.png", { type: "image/png" }), "image");
    assert.deepEqual(f.objects.get(`work/originals/${uploaded.id}`), original);
    assert.equal((await sharp(f.objects.get(`work/images/${uploaded.id}.webp`)!).metadata()).format, "webp");
    assert.equal(uploaded.url, `/api/admin/publishing/images/${uploaded.id}`);
    assert.equal(f.rows[0]!.kind, "image");
    const read = await readAsset(f.client, uploaded.id, "image");
    assert.deepEqual(Buffer.from(read.bytes), f.objects.get(`work/images/${uploaded.id}.webp`));
    const pdf = Buffer.from("%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n");
    const resume = await uploadAsset(f.client, "editor", new File([pdf], "resume.pdf", { type: "application/pdf" }), "pdf");
    assert.deepEqual(f.objects.get(`work/resumes/${resume.id}.pdf`), pdf);
    assert.equal(f.rows[1]!.kind, "pdf");
    f.corrupt();
    await assert.rejects(readAsset(f.client, uploaded.id, "image"), /could not be verified/);
    await assert.rejects(readAsset(f.client, resume.id, "pdf"), /could not be verified/);
  } finally { mock.restoreAll(); }
});

test("corrupt storage read-back and invalid PDF never register a usable work asset", async () => {
  const f = fixture();
  try {
    await assert.rejects(uploadAsset(f.client, "editor", new File(["not a PDF"], "resume.pdf", { type: "application/pdf" }), "pdf"));
    assert.equal(f.rows.length, 0);
    assert.equal(f.objects.size, 0);
    f.corrupt();
    const pdf = Buffer.from("%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n");
    await assert.rejects(uploadAsset(f.client, "editor", new File([pdf], "resume.pdf", { type: "application/pdf" }), "pdf"));
    assert.equal(f.rows.length, 0);
    assert.equal(f.objects.size, 1); // retained recovery object; not public or registered
  } finally { mock.restoreAll(); }
});
