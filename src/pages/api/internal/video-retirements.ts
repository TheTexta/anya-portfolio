import { timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { APIRoute } from "astro";
import { env } from "../../../lib/cms/config.server";
import { json } from "../../../lib/cms/http.server";
import { reconcileVideoRetirements } from "../../../lib/publishing/operations.server";

async function emptyBody(request: Request): Promise<boolean> {
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try { reader = request.body?.getReader(); } catch { return false; }
  if (!reader) return true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Body deadline")), 1_000);
  });
  try {
    // Astro's Node adapter supplies a stream even for Content-Length: 0.
    // Ignore empty chunks, but bound both elapsed time and empty-chunk work.
    for (let chunks = 0; chunks < 64; chunks++) {
      const { value, done } = await Promise.race([reader.read(), expired]);
      if (done) return true;
      if (value.byteLength !== 0) return false;
    }
    return false;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    // An uncooperative sender/cancel hook must not hold this response open.
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

// Deliberately separate from cookie-authenticated editor routes. Possession of
// this server-only secret grants only one bounded retirement batch, not publishing.
export const ALL: APIRoute = async ({ request }) => {
  if (request.method !== "POST") {
    const response = json({ error: "Method not allowed." }, 405);
    response.headers.set("Allow", "POST");
    return response;
  }
  const secret = env("ANYA_VIDEO_RECONCILE_SECRET");
  if (!secret || !/^[a-f0-9]{64}$/.test(secret)) return json({ error: "Video retirement is unavailable." }, 503);
  const authorization = Buffer.from(request.headers.get("authorization") || "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (authorization.length !== expected.length ||
      !timingSafeEqual(authorization, expected)) {
    return json({ error: "Unauthorized." }, 401);
  }
  // No IDs, references, URLs, tokens or options are accepted in query/body.
  if (new URL(request.url).search || !await emptyBody(request)) return json({ error: "Send an empty POST without query parameters." }, 400);
  try {
    const url = env("SUPABASE_URL");
    const key = env("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !key) throw new Error("Unavailable");
    const deadline = AbortSignal.timeout(25_000);
    // Independent of CMS/publishing flags so withdrawal can finish during a UI
    // rollback. Every database call is capped at 4s within the overall deadline.
    const client = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: (input, init) => fetch(input, {
        ...init, redirect: "error",
        signal: AbortSignal.any([deadline, AbortSignal.timeout(4_000), ...(init?.signal ? [init.signal] : [])]),
      }) },
    });
    const result = await reconcileVideoRetirements(client, deadline);
    return json(result, result.failed ? 503 : 200);
  } catch {
    // Fixed diagnostics only: never echo upstream errors, content or credentials.
    return json({ error: "Video retirement is temporarily unavailable." }, 503);
  }
};
