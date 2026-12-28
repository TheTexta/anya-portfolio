import type { ProjectDetails } from "../lib/publishing/project-details";
import type { WorkBlock } from "../lib/publishing/content";
export type { WorkBlock, WorkLink as InlineLink } from "../lib/publishing/content";

export const publishingApi = "/api/admin/publishing";
export class PublishingError extends Error {
  constructor(message: string, public status: number, readonly mediaCleanupPending = false) { super(message); this.name = "PublishingError"; }
}

export async function requestPublishing<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(`${publishingApi}${path}`, {
    method,
    headers: body instanceof FormData ? undefined : body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new PublishingError(response.status === 401
      ? "Your session has ended. Keep this tab open, sign in at /admin in another tab, then try again."
      : response.status === 409
        ? data.error || "This item changed in another tab. Your edits are still here. Copy them before reloading."
        : data.error || "The request failed. Your edits are still here. Check your connection and try again.", response.status, data.mediaCleanupPending === true);
  }
  return data as T;
}

/** Small image transfer only; multipart films keep their existing resumable path. */
export function uploadPublishingImage<T>(body: FormData, progress: (percent?: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${publishingApi}/images`);
    xhr.timeout = 120_000;
    xhr.upload.onprogress = event => progress(event.lengthComputable ? event.loaded / event.total * 100 : undefined);
    xhr.upload.onload = () => progress(undefined); // Bytes sent is not storage confirmation.
    const uncertain = () => reject(new Error("Image upload not confirmed. Keep your draft open and check the library before uploading again."));
    xhr.onerror = uncertain; xhr.ontimeout = uncertain; xhr.onabort = uncertain;
    xhr.onload = () => {
      let data: { error?: string } & T;
      try { data = JSON.parse(xhr.responseText); } catch { uncertain(); return; }
      if (!data || typeof data !== "object" || Array.isArray(data)) { uncertain(); return; }
      if (xhr.status >= 200 && xhr.status < 300) resolve(data);
      else reject(new PublishingError(xhr.status === 401
        ? "Your session has ended. Keep this tab open, sign in at /admin in another tab, then try again."
        : data.error || "The image could not be uploaded. Check the library before trying again.", xhr.status));
    };
    xhr.send(body);
  });
}

export interface WorkCategory { id: string; name: string }
export interface WorkPost {
  projectDetails?: ProjectDetails;
  hasUnpublishedChanges?: boolean;
  id: string; title: string; slug: string; categoryId: string | null; revision: number;
  blocks: WorkBlock[]; status: "draft" | "published";
}

export function publicationState(post: Pick<WorkPost, "status" | "hasUnpublishedChanges">) {
  if (post.status === "draft") return { value: "draft", label: "Draft" };
  return post.hasUnpublishedChanges
    ? { value: "published-with-changes", label: "Published with changes" }
    : { value: "published", label: "Published" };
}

export function message(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong. Your edits are still here. Try again.";
}

export function safeLink(value: string): string | undefined {
  try {
    const url = new URL(value);
    if (["https:", "http:"].includes(url.protocol) && /^https?:\/\//i.test(value)
      && !url.username && !url.password && !/[\s\\]/.test(value)) return url.href;
  } catch { /* Invalid URLs are not made clickable. */ }
}
