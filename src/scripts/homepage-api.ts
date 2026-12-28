import { parseDocument, type PortfolioDocument, type PortfolioRecord } from "../lib/cms/content";
import type { homepageHistory as listHistory, reviewHomepage } from "../lib/cms/homepage.server";
import { PublishingError } from "./publishing-api";

export interface HomepageState {
  draft: PortfolioRecord;
  published: PortfolioRecord;
  hasResume: boolean;
}

export type HomepageReview = Awaited<ReturnType<typeof reviewHomepage>>;
type HistoryPage = Awaited<ReturnType<typeof listHistory>>;
type HomepageMutation =
  | { action: "save"; revision: number; document: PortfolioDocument }
  | { action: "publish"; revision: number; publishedRevision: number; catalogueRevision: string }
  | { action: "restore"; revision: number; sourceRevision: number };

function record(value: unknown): PortfolioRecord {
  if (!value || typeof value !== "object" || !("document" in value) || !("revision" in value) ||
    typeof value.revision !== "number" || !Number.isSafeInteger(value.revision) || value.revision < 0 ||
    !("updated_at" in value) || (value.updated_at !== null && typeof value.updated_at !== "string")) {
    throw new Error("Couldn’t confirm the saved homepage. Check the latest saved version.");
  }
  return { document: parseDocument(value.document), revision: value.revision, updated_at: value.updated_at };
}

async function request(path = "", body?: HomepageMutation | FormData): Promise<unknown> {
  const response = await fetch(`/api/admin/homepage${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body && !(body instanceof FormData) ? { "Content-Type": "application/json" } : undefined,
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(body instanceof FormData ? 120_000 : 20_000),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string"
      ? payload.error : "The homepage request failed. Check the saved version and try again.";
    throw new PublishingError(response.status === 401
      ? "Your session has ended. Keep this tab open and sign in again in another tab."
      : error, response.status);
  }
  return payload;
}

export async function requestHomepage(body?: HomepageMutation | FormData): Promise<HomepageState> {
  const value = await request("", body);
  if (!value || typeof value !== "object" || !("draft" in value) || !("published" in value) ||
    !("hasResume" in value) || typeof value.hasResume !== "boolean") {
    throw new Error("Couldn’t confirm the saved homepage. Check the latest saved version.");
  }
  return { draft: record(value.draft), published: record(value.published), hasResume: value.hasResume };
}

export async function homepageHistory(before: number | null): Promise<HistoryPage> {
  const value = await request(`?history=1${before === null ? "" : `&before=${before}`}`);
  if (!value || typeof value !== "object" || !("versions" in value && "nextBefore" in value) ||
      !Array.isArray(value.versions) || !value.versions.every(item => item && typeof item === "object" &&
        typeof item.revision === "number" && (typeof item.updated_at === "string" || item.updated_at === null)) ||
      (typeof value.nextBefore !== "number" && value.nextBefore !== null)) {
    throw new Error("Couldn’t load homepage history. Close history and try again.");
  }
  return { versions: value.versions, nextBefore: value.nextBefore };
}

export async function requestHomepageHistoryVersion(revision: number): Promise<PortfolioRecord> {
  return record(await request(`?history=1&revision=${revision}`));
}

export async function requestHomepageReview(): Promise<HomepageReview> {
  const value = await request("?review=1");
  if (!value || typeof value !== "object" || !("revision" in value && "publishedRevision" in value &&
      "catalogueRevision" in value && "selected" in value && "biography" in value) ||
      typeof value.revision !== "number" || typeof value.publishedRevision !== "number" ||
      typeof value.catalogueRevision !== "string" ||
      !Array.isArray(value.selected) || !value.selected.every(item => item && typeof item === "object" &&
        typeof item.title === "string" && typeof item.label === "string") ||
      !Array.isArray(value.biography) || !value.biography.every(item => item && typeof item === "object" &&
        typeof item.phrase === "string" && (typeof item.before === "string" || item.before === null) &&
        (typeof item.after === "string" || item.after === null))) {
    throw new Error("Couldn’t confirm the live projects. Close this review and try again.");
  }
  return {
    revision: value.revision, publishedRevision: value.publishedRevision,
    catalogueRevision: value.catalogueRevision, selected: value.selected, biography: value.biography,
  };
}

export function homepageWriteUncertain(error: unknown) {
  return !(error instanceof PublishingError) || [401, 403, 408, 409].includes(error.status) || error.status >= 500;
}
