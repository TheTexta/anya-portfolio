import assert from "node:assert/strict";
import test from "node:test";
import type { PortfolioRecord } from "../src/lib/cms/content";
import { defaultDocument } from "../src/lib/cms/default-content";
import { HttpError } from "../src/lib/cms/http.server";
import { createPublicCopyLoader, PortfolioOutage, PUBLIC_COPY_MAX_AGE_MS } from "../src/lib/cms/public-copy.server";

function published(revision = 1): PortfolioRecord {
  return {
    document: {
      ...structuredClone(defaultDocument),
      contact: { message: "Send an email.", email: "old@example.com", linkedin: "https://linkedin.com/in/old" },
      caseStudies: [{ label: "Private after withdrawal", slug: "withdrawable-work" }],
      contactStills: ["00000000-0000-4000-8000-000000000001"],
    },
    revision, updated_at: "2026-12-12T00:00:00Z",
  };
}

test("public copy always revalidates; outage snapshot retains prose only, not references", async () => {
  let calls = 0;
  let failure: Error | undefined;
  const record = published();
  const loader = createPublicCopyLoader(async () => { calls++; if (failure) throw failure; return record; });
  assert.equal(await loader.load("public-backend"), record);
  assert.equal(await loader.load("public-backend"), record);
  failure = new PortfolioOutage();
  const stale = await loader.load("public-backend");
  assert.equal(calls, 3);
  assert.deepEqual(stale.document, {
    version: 1, segments: record.document.segments.map(({ text }) => ({ text })), links: [],
  });
  assert.doesNotMatch(JSON.stringify(stale), /href|linkId|image|caseStudies|contactStills|withdrawable-work/);
  stale.document.segments[0]!.text = "Caller mutation";
  assert.notEqual((await loader.load("public-backend")).document.segments[0]!.text, "Caller mutation");
});

test("five minutes is an absolute bound, never extended by outage reads", async () => {
  let time = 0;
  let outage = false;
  const loader = createPublicCopyLoader(async () => { if (outage) throw new PortfolioOutage(); return published(); }, () => time);
  await loader.load("public-backend");
  outage = true;
  time = PUBLIC_COPY_MAX_AGE_MS - 1;
  assert.equal((await loader.load("public-backend")).revision, 1);
  time++;
  await assert.rejects(loader.load("public-backend"), PortfolioOutage);
  time++;
  await assert.rejects(loader.load("public-backend"), PortfolioOutage);
});

test("the snapshot age includes time spent reading the backend", async () => {
  let time = 0;
  let outage = false;
  const loader = createPublicCopyLoader(async () => {
    if (outage) throw new PortfolioOutage();
    time = PUBLIC_COPY_MAX_AGE_MS;
    return published();
  }, () => time);
  await loader.load("public-backend");
  outage = true;
  await assert.rejects(loader.load("public-backend"), PortfolioOutage);
});

test("cold starts, scope changes and explicit invalidation fail closed", async () => {
  let outage = true;
  const loader = createPublicCopyLoader(async () => { if (outage) throw new PortfolioOutage(); return published(); });
  await assert.rejects(loader.load("first-backend"), PortfolioOutage);
  outage = false;
  await loader.load("first-backend");
  outage = true;
  await assert.rejects(loader.load("different-backend"), PortfolioOutage);
  await assert.rejects(loader.load("first-backend"), PortfolioOutage);
  outage = false;
  await loader.load("first-backend");
  loader.invalidate();
  outage = true;
  await assert.rejects(loader.load("first-backend"), PortfolioOutage);
});

test("missing, forbidden, malformed and unclassified failures evict rather than replay", async () => {
  for (const failure of [new HttpError(404, "Removed"), new HttpError(403, "Private"), new Error("Invalid document")]) {
    let next: Error | undefined;
    const loader = createPublicCopyLoader(async () => { if (next) throw next; return published(); });
    await loader.load("public-backend");
    next = failure;
    await assert.rejects(loader.load("public-backend"), error => error === failure);
    next = new PortfolioOutage();
    await assert.rejects(loader.load("public-backend"), PortfolioOutage);
  }
});

test("a newer successful read replaces old public copy immediately", async () => {
  let value = published();
  let outage = false;
  const loader = createPublicCopyLoader(async () => { if (outage) throw new PortfolioOutage(); return value; });
  await loader.load("public-backend");
  value = published(2);
  value.document.segments = [{ text: "Replacement public biography." }];
  value.document.links = [];
  await loader.load("public-backend");
  outage = true;
  assert.deepEqual((await loader.load("public-backend")).document.segments, value.document.segments);
});

test("publication invalidation prevents an already-running read from restoring the snapshot", async () => {
  let resolve!: (value: PortfolioRecord) => void;
  let outage = false;
  const loader = createPublicCopyLoader(() => outage
    ? Promise.reject(new PortfolioOutage())
    : new Promise<PortfolioRecord>(done => { resolve = done; }));
  const pending = loader.load("public-backend");
  loader.invalidate();
  resolve(published());
  await pending;
  outage = true;
  await assert.rejects(loader.load("public-backend"), PortfolioOutage);
});
