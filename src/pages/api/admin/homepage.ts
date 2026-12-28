import type { APIRoute } from "astro";
import { requireEditor } from "../../../lib/cms/backend.server";
import { env } from "../../../lib/cms/config.server";
import { ContentError, parseDocument } from "../../../lib/cms/content";
import { assertSameOrigin, HttpError, json, readJson } from "../../../lib/cms/http.server";
import {
  changeHomepageResume, homepageHistory, homepageHistoryVersion, homepageRevision, homepageUnavailable, publishHomepage,
  readHomepage, restoreHomepage, reviewHomepage, saveHomepage,
} from "../../../lib/cms/homepage.server";
import { readUploadForm, uploadFile } from "../../../lib/publishing/storage.server";

function failure(error: unknown): Response {
  if (error instanceof HttpError) return json({ error: error.message }, error.status);
  if (error instanceof ContentError) return json({ error: error.message }, 400);
  return json({ error: homepageUnavailable }, 503);
}

export const GET: APIRoute = async ({ request, cookies }) => {
  try {
    const { client } = await requireEditor(cookies, request);
    const { searchParams: query, origin } = new URL(request.url);
    if (query.get("history") === "1") {
      const selected = query.get("revision");
      if (selected !== null) return json(await homepageHistoryVersion(client, queryRevision(selected)));
      const before = query.get("before");
      return json(await homepageHistory(client, before === null ? null : queryRevision(before)));
    }
    if (query.get("review") === "1") return json(await reviewHomepage(client, origin));
    return json(await readHomepage(client));
  } catch (error) { return failure(error); }
};

function formValue(form: FormData, key: string): string {
  const values = form.getAll(key);
  if (values.length !== 1 || typeof values[0] !== "string") {
    throw new HttpError(400, "Review the Contact paragraph and résumé before trying again.");
  }
  return values[0];
}

function formRevision(form: FormData, key: string): number {
  return queryRevision(formValue(form, key));
}

function queryRevision(value: string): number {
  return homepageRevision(/^[0-9]+$/.test(value) ? Number(value) : undefined);
}

function formContact(form: FormData): unknown {
  const contact = formValue(form, "contact");
  if (contact.length > 16_000) throw new HttpError(413, "The Contact paragraph is too large.");
  try {
    return JSON.parse(contact);
  } catch {
    throw new HttpError(400, "Review the Contact paragraph before trying again.");
  }
}

export const POST: APIRoute = async ({ request, cookies }) => {
  try {
    assertSameOrigin(request, env("SITE_URL"));
    const { client, user } = await requireEditor(cookies, request);
    if (request.headers.get("content-type")?.startsWith("multipart/form-data;")) {
      const form = await readUploadForm(request);
      const expected = { revision: formRevision(form, "revision"), publishedRevision: formRevision(form, "publishedRevision") };
      const action = formValue(form, "action");
      if (action !== "resume" && action !== "withdraw") throw new HttpError(400, "Choose a résumé action.");
      if (action === "withdraw" && form.has("file")) throw new HttpError(400, "Remove the selected file before withdrawal.");
      const current = await readHomepage(client);
      return json(await changeHomepageResume(current, expected, user.id,
        action === "resume" ? { kind: action, file: uploadFile(form) } : { kind: action }, () => formContact(form)));
    }
    const input = await readJson(request);
    const revision = homepageRevision(input.revision);
    switch (input.action) {
      case "save": return json(await saveHomepage(client, revision, parseDocument(input.document)));
      case "restore": return json(await restoreHomepage(client, revision, homepageRevision(input.sourceRevision)));
      case "publish": return json(await publishHomepage(client, {
        revision, publishedRevision: homepageRevision(input.publishedRevision),
      }, input.catalogueRevision));
      default: throw new HttpError(400, "Choose a homepage action.");
    }
  } catch (error) { return failure(error); }
};
