import assert from "node:assert/strict";
import { test } from "node:test";
import type { APIContext } from "astro";
import { ALL } from "../src/pages/api/internal/video-retirements";

const secret = "1a".repeat(32); // synthetic; never use this value in a deployment
const base = "https://anya.example.test/api/internal/video-retirements";

test("scheduler endpoint fails closed: POST + dedicated header only, no cookies/query/body overrides", async () => {
  const originalFetch = globalThis.fetch;
  const original = process.env.ANYA_VIDEO_RECONCILE_SECRET;
  const run = (request: Request) => ALL({ request } as APIContext);
  try {
    globalThis.fetch = async () => { throw new Error("No external I/O allowed before authorization/validation"); };
    delete process.env.ANYA_VIDEO_RECONCILE_SECRET;
    assert.equal((await run(new Request(base, { method: "POST" }))).status, 503);
    for (const value of ["short", "A".repeat(64), "x".repeat(64), "a".repeat(63)]) {
      process.env.ANYA_VIDEO_RECONCILE_SECRET = value;
      assert.equal((await run(new Request(base, { method: "POST", headers: { authorization: `Bearer ${value}` } }))).status, 503);
    }
    process.env.ANYA_VIDEO_RECONCILE_SECRET = secret;
    let bodyReads = 0;
    const unauthorized = new Request(base, { method: "POST" });
    Object.defineProperty(unauthorized, "body", { get: () => { bodyReads++; throw new Error("Do not read before authentication"); } });
    assert.equal((await run(unauthorized)).status, 401);
    assert.equal(bodyReads, 0);
    for (const method of ["GET", "HEAD", "PUT", "DELETE", "OPTIONS"]) {
      const response = await run(new Request(base, { method, headers: { authorization: `Bearer ${secret}` } }));
      assert.equal(response.status, 405);
      assert.equal(response.headers.get("allow"), "POST");
    }
    for (const authorization of ["", secret, `Basic ${secret}`, `Bearer ${"b".repeat(64)}`, `Bearer ${"é".repeat(64)}`]) {
      const response = await run(new Request(base, {
        method: "POST", headers: { authorization, cookie: "editor-session=not-authority" },
      }));
      assert.equal(response.status, 401);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.doesNotMatch(await response.text(), /1a1a|editor-session/);
    }
    for (const request of [
      new Request(`${base}?secret=${secret}`, { method: "POST", headers: { authorization: `Bearer ${secret}` } }),
      new Request(base, { method: "POST", headers: { authorization: `Bearer ${secret}` }, body: '{"reference":"do-not-use"}' }),
    ]) assert.equal((await run(request)).status, 400);
  } finally {
    globalThis.fetch = originalFetch;
    if (original === undefined) delete process.env.ANYA_VIDEO_RECONCILE_SECRET; else process.env.ANYA_VIDEO_RECONCILE_SECRET = original;
  }
});

test("adapter streams reject bytes, endless empty chunks and pending reads without waiting for cancellation", async () => {
  const original = process.env.ANYA_VIDEO_RECONCILE_SECRET;
  const originalFetch = globalThis.fetch;
  const run = (body: ReadableStream<Uint8Array>) => ALL({
    request: new Request(base, {
      method: "POST", headers: { authorization: `Bearer ${secret}`, "content-length": "0" }, body, duplex: "half",
    } as RequestInit),
  } as APIContext);
  try {
    process.env.ANYA_VIDEO_RECONCILE_SECRET = secret;
    globalThis.fetch = async () => { throw new Error("Rejected bodies must never reach the backend"); };
    assert.equal((await run(new ReadableStream({ start(controller) {
      controller.enqueue(new Uint8Array()); controller.enqueue(new Uint8Array([1]));
    } }))).status, 400);
    let emptyChunks = 0;
    assert.equal((await run(new ReadableStream({ pull(controller) {
      emptyChunks++; controller.enqueue(new Uint8Array());
    } }))).status, 400);
    assert.ok(emptyChunks <= 65);
    let cancelled = false;
    const started = performance.now();
    assert.equal((await run(new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array()); },
      cancel() { cancelled = true; return new Promise(() => {}); },
    }))).status, 400);
    assert.ok(cancelled);
    assert.ok(performance.now() - started < 3_000);
  } finally {
    globalThis.fetch = originalFetch;
    if (original === undefined) delete process.env.ANYA_VIDEO_RECONCILE_SECRET; else process.env.ANYA_VIDEO_RECONCILE_SECRET = original;
  }
});

test("scheduler runs with CMS gates off, reports only aggregate diagnostics, bounds I/O and handles lost responses", async () => {
  const originalFetch = globalThis.fetch;
  const originalTimeout = AbortSignal.timeout;
  const timeouts: number[] = [];
  const values = {
    ANYA_VIDEO_RECONCILE_SECRET: secret, CMS_ENABLED: "false", ANYA_PUBLISHING_ENABLED: "false",
    SUPABASE_URL: "https://database.example.test", SUPABASE_SERVICE_ROLE_KEY: "dummy-service",
    ANYA_VIDEO_API_URL: "https://video.example.test", ANYA_VIDEO_API_TOKEN: "dummy-video",
  };
  const before = Object.fromEntries(Object.keys(values).map((key) => [key, process.env[key]]));
  const requests: string[] = [];
  let failure: "none" | "video" | "claim" | "ack" | "pending" | "no-work" = "none";
  const run = (body?: ReadableStream<Uint8Array>) => ALL({
    request: new Request(base, { method: "POST", headers: { authorization: `Bearer ${secret}`, "content-length": "0" },
      ...(body ? { body, duplex: "half" } : {}),
    } as RequestInit),
  } as APIContext);
  try {
    Object.assign(process.env, values);
    AbortSignal.timeout = (milliseconds) => {
      timeouts.push(milliseconds);
      return originalTimeout(milliseconds);
    };
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      const headers = new Headers(init?.headers);
      requests.push(url.pathname);
      assert.equal(init?.redirect, "error");
      assert.ok(init?.signal instanceof AbortSignal);
      assert.equal(init.signal.aborted, false);
      assert.equal(init.method, "POST");
      if (url.hostname === "video.example.test") {
        assert.equal(headers.get("authorization"), "Bearer dummy-video");
        assert.equal(url.pathname, "/videos/original/unpublish");
        assert.deepEqual(JSON.parse(String(init.body)), { reference: "immutable-old-generation" });
        return failure === "video" ? new Response("PRIVATE signed URL and upstream token", { status: 500 })
          : Response.json({ id: "original", reference: "immutable-old-generation", referenceCount: 2, status: "published" });
      }
      assert.equal(url.hostname, "database.example.test");
      assert.equal(headers.get("apikey"), "dummy-service");
      if (url.pathname.endsWith("anya_work_claim_video_retirements")) {
        if (failure === "claim") return Response.json({ code: "PRIVATE", message: "sensitive diagnostic" }, { status: 503 });
        assert.match(JSON.parse(String(init.body)).p_claim, /^[0-9a-f-]{36}$/);
        return Response.json(failure === "no-work" ? [] : [{ operation_id: "old", video_id: "original", reference: "immutable-old-generation" }]);
      }
      if (url.pathname.endsWith("anya_work_finish_video_retirement")) {
        if (failure === "ack") throw new Error("lost DB response with sensitive content");
        const body = JSON.parse(String(init.body));
        assert.equal(body.p_operation, "old");
        assert.equal(body.p_video, "original");
        assert.equal(body.p_synced, failure !== "video");
        return Response.json(true);
      }
      assert.ok(url.pathname.endsWith("anya_work_video_retirement_pending"));
      if (failure === "pending") throw new Error("sensitive internal pending query failure");
      return Response.json(failure !== "none" && failure !== "no-work");
    };
    const response = await run();
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { attempted: 1, retired: 1, failed: 0, mediaCleanupPending: false });
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(requests.length, 4);
    assert.deepEqual(timeouts.slice().sort((a, b) => a - b), [4_000, 4_000, 4_000, 15_000, 25_000]);
    for (const emptyChunks of [0, 3]) {
      const stream = new ReadableStream<Uint8Array>({ start(controller) {
        for (let i = 0; i < emptyChunks; i++) controller.enqueue(new Uint8Array());
        controller.close();
      } });
      const adapterResponse = await run(stream);
      assert.equal(adapterResponse.status, 200);
      assert.deepEqual(await adapterResponse.json(), { attempted: 1, retired: 1, failed: 0, mediaCleanupPending: false });
    }
    for (const mode of ["video", "claim", "ack", "pending"] as const) {
      failure = mode;
      const response = await run();
      assert.equal(response.status, 503);
      const body = await response.text();
      assert.doesNotMatch(body, /PRIVATE|signed|sensitive|dummy-|https:|original|immutable|old/);
      if (mode === "video" || mode === "ack") assert.deepEqual(JSON.parse(body), {
        attempted: 1, retired: 0, failed: 1, mediaCleanupPending: true,
      });
    }
    failure = "no-work";
    assert.deepEqual(await (await run()).json(), { attempted: 0, retired: 0, failed: 0, mediaCleanupPending: false });
    assert.ok(requests.every((path) => !path.endsWith("/publish") && !path.includes("begin_publication") && !path.includes("finish_publication")));
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    assert.equal((await run()).status, 503);
  } finally {
    globalThis.fetch = originalFetch;
    AbortSignal.timeout = originalTimeout;
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});
