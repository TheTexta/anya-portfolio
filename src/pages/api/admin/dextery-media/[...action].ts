import type { APIRoute } from "astro";
import { requireEditor } from "../../../../lib/cms/backend.server";
import { env } from "../../../../lib/cms/config.server";
import { assertSameOrigin, HttpError, json, readJson } from "../../../../lib/cms/http.server";
import { createMediaServer } from "../../../../lib/dextery-media/dextery-server";
import { requirePublishing } from "../../../../lib/publishing/config.server";
import { UUID } from "../../../../lib/publishing/content";
import { isSharedMediaKind, isSharedMediaType, sharedMediaBase } from "../../../../lib/shared-media";

export const ALL: APIRoute = async ({ cookies, request }) => {
  try {
    if (env("DEXTERY_MEDIA_ENABLED") !== "true") throw new HttpError(404, "Shared media is not enabled.");
    requirePublishing();
    const { pathname, searchParams } = new URL(request.url);
    const [, id, action, ...rest] = pathname.slice(sharedMediaBase.length + 1).split("/");
    const collection = pathname === `${sharedMediaBase}/assets`;
    const item = pathname.startsWith(`${sharedMediaBase}/assets/`) && UUID.test(id ?? "") && !rest.length;
    const read = request.method === "GET";
    const write = request.method === "POST";
    if (!(collection && (read || write)) &&
        !(item && ((read && (action === undefined || action === "preview")) ||
          (write && ["parts", "complete", "retry", "abort"].includes(action))))) {
      throw new HttpError(404, "Route not found.");
    }
    if (write) assertSameOrigin(request, env("SITE_URL"));
    await requireEditor(cookies, request);
    const origin = env("DEXTERY_MEDIA_ORIGIN");
    const token = env("DEXTERY_MEDIA_TOKEN");
    if (!origin || !token) throw new HttpError(503, "Shared media is not configured yet.");
    const server = createMediaServer({ origin, token });
    if (read && collection) {
      const kinds = searchParams.getAll("kind");
      if (kinds.length !== 1 || !isSharedMediaKind(kinds[0])) {
        throw new HttpError(400, "Choose a shared media type. Films are listed under site uploads.");
      }
    } else if (searchParams.size) {
      throw new HttpError(400, "Unexpected shared media parameters.");
    }
    if (item) {
      const asset = await server.get(id);
      if (asset.id !== id || asset.project !== "anya" || !isSharedMediaKind(asset.kind)) {
        throw new HttpError(404, "Shared file not found.");
      }
      if (read && action === undefined) return json(asset);
    }
    if (collection && write) {
      const { filename, size, contentType, fingerprint } = await readJson(request);
      if (!isSharedMediaType(contentType)) {
        throw new HttpError(415, "Choose an image, GIF, audio file or PDF. Upload films in the project editor.");
      }
      const headers = new Headers({ "Content-Type": "application/json" });
      const key = request.headers.get("Idempotency-Key");
      if (key !== null) headers.set("Idempotency-Key", key);
      headers.set("Origin", request.headers.get("Origin")!);
      const creation = new Request(request.url, {
        method: "POST", headers, signal: request.signal, body: JSON.stringify({ filename, size, contentType, fingerprint }),
      });
      return await server.proxy(creation, sharedMediaBase);
    }
    return await server.proxy(request, sharedMediaBase);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    if (error && typeof error === "object" && "status" in error && error.status === 404) {
      return json({ error: "Shared file not found." }, 404);
    }
    return json({ error: "Shared media is temporarily unavailable. Refresh to check the file and try again." }, 502);
  }
};
