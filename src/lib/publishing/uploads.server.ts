import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { env } from "../cms/config.server";
import { HttpError } from "../cms/http.server";
import { identifier, VIDEO_ID } from "./content";
import { databaseError, rpc } from "./database.server";
import { prepareFileRemoval } from "./storage.server";
import { parseVideoState, videoRequest } from "./video.server";

type Kind = "image" | "homepage" | "video" | "pdf";
export type Upload = {
  id: string; kind: Kind; createdAt: string; size: number | null; dimensions: string | null;
  label: string | null; placements: number; blocked: string | null; pending: boolean;
  usedInPublishedProject?: boolean;
  locations: { title: string; postId: string; visibility: string; revision: number }[];
  videoStatus?: string;
  previewReady?: boolean;
};

function mediaKind(value: unknown): Kind {
  if (value === "image" || value === "homepage" || value === "pdf" || value === "video") return value;
  throw new HttpError(400, "Choose a media type.");
}

export async function inspectUploads(client: SupabaseClient, params: URLSearchParams) {
  const filter = params.get("kind") ?? "all";
  const offset = params.get("offset") ?? "0";
  const search = (params.get("q") ?? "").trim().toLowerCase();
  if (!/^(0|[1-9]\d{0,6})$/.test(offset)) throw new HttpError(400, "Choose a valid media page.");
  if (search.length > 100 || /\p{Cc}/u.test(search)) throw new HttpError(400, "Use up to 100 characters to search Media.");
  const kind = filter === "all" ? filter : mediaKind(filter);
  let cursor = Number(offset);
  const items: Upload[] = [];
  // The existing read RPC pages the private catalogue. Bound each search request
  // and return a continuation when the remaining uploads haven't been searched.
  for (let page = 0; page < 8; page++) {
    const rows = await rpc<Upload[]>(client, "anya_inspect_uploads", { p_kind: kind, p_offset: cursor });
    for (const item of rows.slice(0, 12)) {
      if (items.length === 12) return { items, more: true, nextOffset: cursor };
      cursor++;
      if (!search || [item.label, item.id, ...item.locations.map(use => use.title)].some(
        value => value?.toLowerCase().includes(search),
      )) items.push(item);
    }
    if (rows.length <= 12) return { items, more: false, nextOffset: null };
    if (!search || items.length === 12) break;
  }
  return { items, more: true, nextOffset: cursor };
}

export async function inspectUpload(client: SupabaseClient, kind: Kind, id: string): Promise<Upload> {
  if (kind === "video") {
    if (!VIDEO_ID.test(id)) throw new HttpError(400, "Invalid video.");
  } else identifier(id);
  const [item] = await rpc<Upload[]>(client, "anya_inspect_uploads", { p_kind: kind, p_offset: 0, p_id: id });
  if (!item || item.id !== id || item.kind !== kind) throw new HttpError(404, "Upload not found. Reload Media.");
  if (kind !== "video" || item.pending) return item;
  try {
    const details = await videoRequest(`/videos/${id}`);
    const state = parseVideoState(details);
    if (state.id !== id) throw new Error();
    item.videoStatus = state.status;
    item.previewReady = state.previewReady;
    item.size = state.size ?? null;
    if (typeof details.filename === "string") item.label = details.filename.slice(0, 255);
    if (state.status !== "ready" || !Array.isArray(details.references) || details.references.length !== 0) {
      item.blocked ??= "Only finished, private films without public links can be removed.";
    } else if (!item.blocked && env("CMS_MEDIA_DELETE_ENABLED") === "true") {
      // A legacy or remotely processed upload may look ready without having
      // verifiable ownership of every output. Do not reserve it on this site.
      item.blocked = "The video service couldn’t verify every file for removal.";
      const review = await videoRequest(`/videos/${id}/delete-unused`);
      if (review.id === id && review.eligible === true && Object.keys(review).length === 2) item.blocked = null;
    }
  } catch {
    item.blocked ??= "Film status unavailable. Try inspecting it again.";
  }
  return item;
}

export async function deleteUpload(client: SupabaseClient, id: string, input: Record<string, unknown>) {
  if (env("CMS_MEDIA_DELETE_ENABLED") !== "true") throw new HttpError(403, "File removal is disabled.");
  const kind = mediaKind(input.kind);
  if (input.confirm !== "delete-permanently" || typeof input.createdAt !== "string") {
    throw new HttpError(400, "Confirm permanent removal first.");
  }
  const item = await inspectUpload(client, kind, id);
  if (item.blocked !== null || item.placements !== 0 || item.createdAt !== input.createdAt ||
      typeof item.pending !== "boolean" || item.pending !== input.pending) {
    throw new HttpError(409, "The file is in use or its status changed. Reload Media before retrying.");
  }
  const removeFiles = kind === "video" ? null : await prepareFileRemoval(kind, id, item.pending);
  const inventory = removeFiles?.inventory ?? {
    scope: createHash("sha256").update(`anya:${env("ANYA_VIDEO_API_URL")}`).digest("hex"), files: [],
  };
  const { data: job, error } = await client.rpc("anya_reserve_removal", {
    p_kind: kind, p_id: id, p_uploaded_at: item.createdAt, p_inventory: inventory,
  });
  if (error && ["PT409", "55P03", "23503", "P0002"].includes(error.code)) {
    throw new HttpError(409, "This file changed or is in use. Reload Media to check.");
  }
  databaseError(error);
  if (job?.id !== id || job.kind !== kind) throw new HttpError(503, "Removal not confirmed. Reload Media.");
  try {
    if (job.inventory?.scope !== inventory.scope) throw new Error();
    if (removeFiles) await removeFiles.remove(job.inventory);
    else {
      const result = await videoRequest(`/videos/${id}/delete-unused`, "POST", { confirm: "delete-permanently" });
      if (result.deletedId !== id || Object.keys(result).length !== 1) throw new Error();
    }
    const finished = await rpc<string>(client, "anya_finish_removal", { p_kind: kind, p_id: id });
    if (finished !== id) throw new Error();
    return { deletedId: id, kind };
  } catch {
    throw new HttpError(503, "Removal not confirmed. Reload Media to check for pending cleanup.");
  }
}

export async function uploadDetails(client: SupabaseClient, id: string, params: URLSearchParams) {
  const item = await inspectUpload(client, mediaKind(params.get("kind")), id);
  if (env("CMS_MEDIA_DELETE_ENABLED") !== "true") item.blocked ??= "File removal is disabled.";
  return item;
}
