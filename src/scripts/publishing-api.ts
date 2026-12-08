export const publishingApi = "/api/admin/publishing";
export class PublishingError extends Error {
  constructor(message: string, public status: number) { super(message); this.name = "PublishingError"; }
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
        : data.error || "The request failed. Your edits are still here. Check your connection and try again.", response.status);
  }
  return data as T;
}

export interface WorkCategory { id: string; name: string }
export interface InlineLink { start: number; end: number; href: string }
export type WorkBlock =
  | { type: "paragraph"; text: string; links?: InlineLink[] }
  | { type: "heading"; text: string; links?: InlineLink[] }
  | { type: "image"; assetId: string; alt: string; caption?: string; url?: string }
  | { type: "video"; videoId: string; caption?: string; playbackUrl?: string; posterUrl?: string };
export interface WorkPost {
  id: string; title: string; slug: string; categoryId: string | null; revision: number;
  blocks: WorkBlock[]; status: "draft" | "published";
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
