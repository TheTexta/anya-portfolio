import type { APIContext } from "astro";
import { requireEditor } from "./backend.server";
import { env } from "./config.server";
import { ContentError } from "./content";
import { assertSameOrigin, HttpError, json } from "./http.server";

export async function authorizePreview({ request, cookies }: Pick<APIContext, "request" | "cookies">) {
  await requireEditor(cookies, request);
  if (request.method !== "POST") throw new HttpError(405, "Open the preview from the editor.");
  assertSameOrigin(request, env("SITE_URL"));
}

export function previewError(error: unknown) {
  if (error instanceof HttpError) return json({ error: error.message }, error.status);
  if (error instanceof ContentError) return json({ error: error.message }, 400);
  return json({ error: "The preview is temporarily unavailable. Your edits are still here. Try again." }, 503);
}
