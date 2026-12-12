import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_CATEGORIES } from "../src/lib/publishing/content";
import { reconcileVideoRetirements } from "../src/lib/publishing/operations.server";

test("retirement batches: bounded expiry/claims, failure fairness, fencing, crash recovery and service-only access", async () => {
  const db = new PGlite();
  const editor = "00000000-0000-4000-8000-000000000001";
  const post = "00000000-0000-4000-8000-000000000201";
  const claim = "00000000-0000-4000-8000-000000000801";
  const nextClaim = "00000000-0000-4000-8000-000000000802";
  const live = "00000000-0000-4000-8000-000000000900";
  type Ref = { operation_id: string; video_id: string; reference: string };
  const call = async <T>(name: string, args: unknown[] = []): Promise<T> =>
    (await db.query<{ result: T }>(`select public.${name}(${args.map((_, i) => `$${i + 1}`).join(",")}) result`, args)).rows[0]!.result;
  const take = async (token: string) => (await db.query<Ref>("select * from public.anya_work_claim_video_retirements($1)", [token])).rows;
  const finish = (ref: Ref, token: string, synced = true) =>
    call<boolean>("anya_work_finish_video_retirement", [ref.operation_id, ref.video_id, token, synced]);
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
      grant usage on schema public to anon, authenticated, service_role;
      insert into auth.users values ('${editor}');
    `);
    for (const filename of ["202611090001_anya_portfolio_cms.sql", "202612070001_anya_work_publishing.sql"]) {
      await db.exec(await readFile(new URL(`../supabase/migrations/${filename}`, import.meta.url), "utf8"));
    }
    await call("anya_work_create_post", [post, "unchanged", "Private", DEFAULT_CATEGORIES[0].id, editor]);
    await db.exec(`
      insert into public.anya_work_videos(id, created_by) values ('original', '${editor}');
      insert into public.anya_work_publications(id, post_id, revision, action, state, title, category_id, blocks)
      select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, '${post}', 0,
        'publish', 'aborted', 'History', '${DEFAULT_CATEGORIES[0].id}', '[]'::jsonb
      from generate_series(301, 313) n;
      insert into public.anya_work_video_refs(operation_id, video_id, reference, desired)
      select id, 'original', 'anya-work:' || post_id || ':' || id, false from public.anya_work_publications;
    `);
    // Exercise the migration against an existing backlog, not just an empty DB.
    await db.exec(await readFile(new URL("../supabase/migrations/202612120002_anya_video_retirement.sql", import.meta.url), "utf8"));
    await db.exec("set role service_role");
    const snapshot = (await db.query("select id, slug, title, revision, published_revision, blocks from public.anya_work_posts")).rows;
    const refsBefore = (await db.query("select operation_id, video_id, reference from public.anya_work_video_refs order by operation_id")).rows;
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      for (const [name, args] of [
        ["anya_work_claim_video_retirements", [claim]],
        ["anya_work_finish_video_retirement", [post, "original", claim, true]],
        ["anya_work_video_retirement_pending", []],
      ] as const) await assert.rejects(call(name, [...args]), /permission denied/);
      await assert.rejects(db.query("select retirement_claim from public.anya_work_video_refs"), /permission denied/);
    }
    await db.exec("set role service_role");
    const first = await take(claim);
    assert.equal(first.length, 6);
    const retryState = (await db.query<{ retirement_attempts: number; seconds: number }>(`
      select retirement_attempts, extract(epoch from retirement_next_attempt_at - retirement_last_attempt_at)::int seconds
      from public.anya_work_video_refs where retirement_claim = $1
    `, [claim])).rows;
    assert.ok(retryState.every((row) => row.retirement_attempts === 1 && row.seconds === 120));
    // Simulated overlap: committed leases prevent the same batch being claimed.
    const second = await take(nextClaim);
    assert.equal(second.length, 6);
    assert.ok(second.every((ref) => !first.some((other) => other.operation_id === ref.operation_id)));
    for (const ref of first) assert.equal(await finish(ref, claim, false), true); // permanent failures
    for (const ref of second) assert.equal(await finish(ref, nextClaim), true);
    const last = await take(nextClaim);
    assert.equal(last.length, 1); // failures did not starve the seventh or thirteenth row
    assert.equal(await finish(last[0]!, nextClaim), true);
    assert.equal((await take(nextClaim)).length, 0); // no retry storm
    assert.equal(await call("anya_work_video_retirement_pending"), true);

    // No acknowledgement / process death: retry only once its durable lease is due.
    await db.exec("update public.anya_work_video_refs set retirement_next_attempt_at = now() - interval '1 second' where not synced");
    const crashed = await take(claim);
    assert.equal(crashed.length, 6);
    assert.equal((await take(nextClaim)).length, 0);
    await db.exec("update public.anya_work_video_refs set retirement_next_attempt_at = now() - interval '1 second' where not synced");
    const recovered = await take(nextClaim);
    assert.deepEqual(recovered.map((ref) => ref.reference).sort(), crashed.map((ref) => ref.reference).sort());
    assert.equal(await finish(crashed[0]!, claim), false); // late worker cannot acknowledge a newer claim
    assert.equal(await finish(recovered[0]!, nextClaim), true);
    await db.exec("update public.anya_work_video_refs set retirement_attempts = 2147483647, retirement_next_attempt_at = now() - interval '1 second' where not synced");
    const capped = await take(claim);
    assert.equal(capped.length, 5);
    assert.ok((await db.query<{ seconds: number }>(`
      select extract(epoch from retirement_next_attempt_at - retirement_last_attempt_at)::int seconds
      from public.anya_work_video_refs where retirement_claim = $1
    `, [claim])).rows.every((row) => row.seconds === 3600));
    for (const ref of capped) await finish(ref, claim);
    assert.equal(await call("anya_work_video_retirement_pending"), false);
    assert.deepEqual((await db.query("select id, slug, title, revision, published_revision, blocks from public.anya_work_posts")).rows, snapshot);
    assert.deepEqual((await db.query("select operation_id, video_id, reference from public.anya_work_video_refs order by operation_id")).rows, refsBefore);
    assert.equal((await db.query("select * from public.anya_work_published_posts")).rows.length, 0);

    // A live generation of the same film must never be retired.
    await call("anya_work_begin_publication", [post, 0, "publish", live]); // no blocks yet
    await db.query("insert into public.anya_work_video_refs(operation_id, video_id, reference, desired, synced) values ($1, 'original', $2, true, true)", [live, `anya-work:${post}:${live}`]);
    assert.equal((await take(claim)).length, 0);
    assert.equal(await finish({ operation_id: live, video_id: "original", reference: "" }, claim), false);
    await db.query("update public.anya_work_publications set lease_until = now() - interval '1 minute' where id = $1", [live]);
    const expired = await take(claim);
    assert.equal(expired.length, 1);
    assert.equal(expired[0]!.reference, `anya-work:${post}:${live}`);
    assert.equal((await db.query<{ state: string }>("select state from public.anya_work_publications where id = $1", [live])).rows[0]!.state, "aborted");
    await finish(expired[0]!, claim);

    // Seven abandoned posts require two passes: expiry itself is bounded too.
    await db.exec(`
      reset role;
      insert into public.anya_work_posts(id, slug, title, category_id, created_by)
      select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'abandoned-' || n,
        'Private', '${DEFAULT_CATEGORIES[0].id}', '${editor}' from generate_series(1001, 1007) n;
      insert into public.anya_work_publications(id, post_id, revision, action, title, category_id, blocks, lease_until)
      select id, id, 0, 'publish', title, category_id, '[]'::jsonb, now() - interval '1 minute'
      from public.anya_work_posts where slug like 'abandoned-%';
      set role service_role;
    `);
    assert.equal((await take(claim)).length, 0);
    assert.equal((await db.query<{ count: number }>("select count(*)::int count from public.anya_work_publications where state = 'preparing'")).rows[0]!.count, 1);
    assert.equal(await call("anya_work_video_retirement_pending"), true);
    await take(nextClaim);
    assert.equal(await call("anya_work_video_retirement_pending"), false);
  } finally { await db.close(); }
});

test("retirement failures and lost acknowledgements stay pending without exposing remote diagnostics", async () => {
  const fetchBefore = globalThis.fetch;
  const before = { url: process.env.ANYA_VIDEO_API_URL, token: process.env.ANYA_VIDEO_API_TOKEN };
  const refs = [
    { operation_id: "one", video_id: "shared", reference: "exact-old-generation-one" },
    { operation_id: "two", video_id: "shared", reference: "exact-old-generation-two" },
    { operation_id: "three", video_id: "missing", reference: "exact-old-generation-three" },
  ];
  const acks: Record<string, unknown>[] = [];
  const client = {
    rpc: async (name: string, args: Record<string, unknown> = {}) => {
      if (name === "anya_work_claim_video_retirements") return { data: refs, error: null };
      if (name === "anya_work_video_retirement_pending") return { data: true, error: null };
      assert.equal(name, "anya_work_finish_video_retirement");
      acks.push(args);
      return args.p_operation === "two" ? { data: null, error: { code: "FETCH_ERROR" } } : { data: true, error: null };
    },
  } as unknown as SupabaseClient;
  const remote: string[] = [];
  try {
    process.env.ANYA_VIDEO_API_URL = "https://video.example.test";
    process.env.ANYA_VIDEO_API_TOKEN = "dummy-token";
    globalThis.fetch = async (input, init) => {
      assert.equal(init?.method, "POST");
      assert.equal(new URL(String(input)).pathname.split("/").at(-1), "unpublish");
      assert.equal(init?.redirect, "error");
      const { reference } = JSON.parse(String(init?.body));
      remote.push(reference);
      if (reference.endsWith("one")) throw new Error("secret private upstream URL and content");
      if (reference.endsWith("three")) return new Response("sensitive 404 body", { status: 404 });
      return Response.json({ id: "shared", reference, referenceCount: 1 });
    };
    const result = await reconcileVideoRetirements(client, AbortSignal.timeout(1_000));
    assert.deepEqual(result, { attempted: 3, retired: 0, failed: 3, mediaCleanupPending: true });
    assert.deepEqual(remote.sort(), refs.map((ref) => ref.reference).sort());
    assert.deepEqual(acks.map((ack) => [ack.p_operation, ack.p_synced]).sort(), [["one", false], ["three", false], ["two", true]]);
    assert.ok(acks.every((ack) => ack.p_claim === acks[0]!.p_claim));
    assert.doesNotMatch(JSON.stringify(result), /exact-|secret|sensitive|private|https:/);
  } finally {
    globalThis.fetch = fetchBefore;
    if (before.url === undefined) delete process.env.ANYA_VIDEO_API_URL; else process.env.ANYA_VIDEO_API_URL = before.url;
    if (before.token === undefined) delete process.env.ANYA_VIDEO_API_TOKEN; else process.env.ANYA_VIDEO_API_TOKEN = before.token;
  }
});

test("retirement requires the exact acknowledgement, not a global unpublished status or zero remaining refs", async () => {
  const originalFetch = globalThis.fetch;
  const before = { url: process.env.ANYA_VIDEO_API_URL, token: process.env.ANYA_VIDEO_API_TOKEN };
  const replies = [
    {}, { id: "different", reference: "ref-1" }, { id: "film-2", reference: "different" }, { id: "film-3" },
    { id: "film-4", reference: "ref-4", referenceCount: 3, status: "published" },
    { id: "film-5", reference: "ref-5", referenceCount: 0, status: "ready" },
  ];
  const acks: boolean[] = [];
  const client = {
    rpc: async (name: string, args: Record<string, unknown> = {}) => {
      if (name === "anya_work_claim_video_retirements") return { data: replies.map((_, i) => ({
        operation_id: `op-${i}`, video_id: `film-${i}`, reference: `ref-${i}`,
      })), error: null };
      if (name === "anya_work_video_retirement_pending") return { data: true, error: null };
      assert.equal(name, "anya_work_finish_video_retirement");
      acks[Number(String(args.p_video).slice(5))] = args.p_synced as boolean;
      return { data: true, error: null };
    },
  } as unknown as SupabaseClient;
  try {
    process.env.ANYA_VIDEO_API_URL = "https://video.example.test";
    process.env.ANYA_VIDEO_API_TOKEN = "dummy-token";
    globalThis.fetch = async (input) => {
      const index = Number(new URL(String(input)).pathname.split("/")[2]!.slice(5));
      return Response.json(replies[index]);
    };
    assert.deepEqual(await reconcileVideoRetirements(client), {
      attempted: 6, retired: 2, failed: 4, mediaCleanupPending: true,
    });
    assert.deepEqual(acks, [false, false, false, false, true, true]);
  } finally {
    globalThis.fetch = originalFetch;
    if (before.url === undefined) delete process.env.ANYA_VIDEO_API_URL; else process.env.ANYA_VIDEO_API_URL = before.url;
    if (before.token === undefined) delete process.env.ANYA_VIDEO_API_TOKEN; else process.env.ANYA_VIDEO_API_TOKEN = before.token;
  }
});
