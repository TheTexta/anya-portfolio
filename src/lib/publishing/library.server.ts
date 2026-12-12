import type { SupabaseClient } from "@supabase/supabase-js";
import { HttpError } from "../cms/http.server";
import { identifier } from "./content";
import { rpc } from "./database.server";

export type MediaVisibility = "draft" | "published" | "history" | "pending";
export interface MediaLibraryItem {
  id: string;
  kind: "image" | "video";
  createdAt: string;
  label: string;
  alt: string | null;
  visibility: Record<MediaVisibility, boolean>;
  usageCount: number;
  usedIn: { postId: string; title: string; slug: string; visibility: MediaVisibility; revision: number }[];
}
export interface MediaLibraryPage {
  items: MediaLibraryItem[];
  nextOffset: number | null;
  limit: number;
  historyCoverage: string;
}

/** Call only after the existing publishing/editor authorization guard, with its
 * service client. No video-service request, signed URL, storage mutation or scan
 * of another project's inventory is performed by this metadata endpoint. */
export async function listMedia(client: SupabaseClient, searchParams: URLSearchParams): Promise<MediaLibraryPage> {
  const allowed = new Set(["kind", "q", "postId", "limit", "offset"]);
  for (const key of searchParams.keys()) {
    if (!allowed.has(key) || searchParams.getAll(key).length !== 1) {
      throw new HttpError(400, "Use one value for each supported media library filter.");
    }
  }
  const kind = searchParams.get("kind");
  if (kind !== "image" && kind !== "video") throw new HttpError(400, "Choose images or videos.");
  const query = searchParams.get("q") ?? "";
  if (query.length > 100 || /[\u0000-\u001f\u007f-\u009f]/.test(query)) {
    throw new HttpError(400, "Search with up to 100 characters, without control characters.");
  }
  function integer(key: string, fallback: number, min: number, max: number) {
    const value = searchParams.get(key);
    if (value === null) return fallback;
    if (!/^(0|[1-9]\d*)$/.test(value) || Number(value) < min || Number(value) > max) {
      throw new HttpError(400, "Use a media page size from 1 to 24 and an offset from 0 to 10000.");
    }
    return Number(value);
  }
  const postId = searchParams.get("postId");
  return rpc<MediaLibraryPage>(client, "anya_work_list_media", {
    p_kind: kind, p_query: query.trim(), p_post_id: postId === null ? null : identifier(postId),
    p_limit: integer("limit", 12, 1, 24), p_offset: integer("offset", 0, 0, 10000),
  });
}
