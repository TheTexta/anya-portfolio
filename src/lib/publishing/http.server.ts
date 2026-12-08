import { HttpError, readBody } from "../cms/http.server";

/** Allows the full 160 KB SQL block envelope plus post metadata; homepage CMS
 * keeps its existing smaller limit and is not affected by this endpoint. */
export async function readPublishingJson(request: Request): Promise<Record<string, unknown>> {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") throw new HttpError(415, "Send this request as JSON.");
  try {
    const input = JSON.parse(await readBody(request, 192_000));
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid input");
    return input;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "The request could not be read. Reload and try again.");
  }
}
