import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { test, mock } from "node:test";
import { GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { SupabaseClient } from "@supabase/supabase-js";
import sharp from "sharp";
import { readAsset, uploadAsset } from "../src/lib/publishing/storage.server";
import { hasAvailableResume } from "../src/lib/publishing/resume.server";

type Asset = { id: string; kind: string; storage_key: string; size: number; sha256: string; width?: number; height?: number };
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

test("ACCESS-019: a résumé is offered only while the same publication and verified size survive storage inspection", async t => {
  const f = fixture();
  t.after(() => mock.restoreAll());
  const settings = {
    CMS_ENABLED: "true", ANYA_PUBLISHING_ENABLED: "true", SUPABASE_URL: "https://fixture.example.test",
    SUPABASE_ANON_KEY: "fixture-anon",
  };
  const before = Object.entries(settings).map(([key]) => [key, process.env[key]] as const);
  t.after(() => {
    for (const [key, value] of before) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  Object.assign(process.env, settings);
  const live = {id:"c630c602-ba10-4e76-944a-c1345d3956eb", size:32, revision:4};
  let reads = 0;
  let confirmed: typeof live | null = live;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(String(url), `${settings.SUPABASE_URL}/rest/v1/rpc/anya_live_resume`);
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer fixture-anon");
    assert.ok(init.signal);
    return Response.json(++reads === 1 ? live : confirmed);
  });
  const key = `work/resumes/${live.id}.pdf`;
  f.objects.set(key, Buffer.alloc(live.size));
  assert.equal(await hasAvailableResume(3), false);
  assert.equal(reads, 1);
  for (confirmed of [live, null, {...live, revision:5}, {...live, id:"82d5d55e-4bfa-44cf-bda6-ee6fa9e37dae"}]) {
    reads = 0;
    assert.equal(await hasAvailableResume(4), confirmed === live);
    assert.equal(reads, 2);
  }
  reads = 0;
  f.objects.set(key, Buffer.alloc(live.size - 1));
  assert.equal(await hasAvailableResume(4), false);
  assert.equal(reads, 1);
});

test("work images preserve private originals and register only verified normalized WebP; resume preserves exact PDF", async () => {
  const f = fixture();
  try {
    const original = await sharp({ create: { width: 1600, height: 800, channels: 3, background: "white" } })
      .withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const uploaded = await uploadAsset(f.client, "editor", new File([new Uint8Array(original)], "still.jpg", { type: "image/jpeg" }), "image");
    assert.deepEqual(f.objects.get(`work/originals/${uploaded.id}`), original);
    const derivative = await sharp(f.objects.get(`work/images/${uploaded.id}.webp`)!).metadata();
    assert.equal(derivative.format, "webp");
    assert.equal(derivative.width, 512);
    assert.equal(derivative.height, 1024);
    assert.equal(uploaded.url, `/api/admin/publishing/images/${uploaded.id}`);
    assert.equal(f.rows[0]!.kind, "image");
    assert.equal(f.rows[0]!.width, derivative.width);
    assert.equal(f.rows[0]!.height, derivative.height);
    const read = await readAsset(f.client, uploaded.id, "image");
    assert.deepEqual(Buffer.from(read.bytes), f.objects.get(`work/images/${uploaded.id}.webp`));
    const pdf = Buffer.from("%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n");
    const resume = await uploadAsset(f.client, "editor", new File([pdf], "resume.pdf", { type: "application/pdf" }), "pdf");
    assert.deepEqual(f.objects.get(`work/resumes/${resume.id}.pdf`), pdf);
    assert.equal(f.rows[1]!.kind, "pdf");
    assert.equal(f.rows[1]!.width, undefined);
    assert.equal(f.rows[1]!.height, undefined);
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
