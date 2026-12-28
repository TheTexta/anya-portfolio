import type { SupabaseClient } from "@supabase/supabase-js";
import { env } from "../cms/config.server";
import { HttpError } from "../cms/http.server";
import { UUID, VIDEO_ID, text } from "./content";
import { databaseError } from "./database.server";
import { parseProcessingProgress, type MultipartVideoState } from "../shared-video/upload";

export type VideoState = MultipartVideoState & {
  parts?: { partNumber: number; etag: string }[];
  retryable?: boolean;
};
export type VideoPolicy = { maxBytes: number; contentTypes: string[]; maxDurationSeconds?: number };
export type VideoPreview = { playbackUrl: string; posterUrl?: string; expiresAt?: string | number };
const CONTENT_TYPE = /^[a-zA-Z0-9][a-zA-Z0-9!#$&^_.+-]{0,126}\/[a-zA-Z0-9][a-zA-Z0-9!#$&^_.+-]{0,126}$/;

export function deliveryUrl(value: unknown): string {
  if (typeof value !== "string" || value.length > 8192 || /[\u0000-\u0020\\]/.test(value)) throw new HttpError(502, "The video service returned an invalid media URL.");
  let url: URL;
  try { url = new URL(value); } catch { throw new HttpError(502, "The video service returned an invalid media URL."); }
  if ((url.protocol !== "https:" && !(url.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) &&
      !import.meta.env?.PROD && env("NODE_ENV") !== "production")) || url.username || url.password ||
      /^https?:\/\/[^/?#]*@/i.test(value)) throw new HttpError(502, "The video service returned an invalid media URL.");
  return value;
}

export async function videoRequest(path: string, method = "GET", body?: unknown, idempotencyKey?: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const base = env("ANYA_VIDEO_API_URL");
  const token = env("ANYA_VIDEO_API_TOKEN");
  if (!base || !token) throw new HttpError(503, "Video uploads are not configured yet.");
  const checked = new URL(deliveryUrl(base));
  if (checked.search || checked.hash) throw new HttpError(503, "Video uploads are not configured correctly.");
  try {
    const response = await fetch(`${base.replace(/\/$/, "")}${path}`, {
      method, redirect: "error", signal: AbortSignal.any([AbortSignal.timeout(15_000), ...(signal ? [signal] : [])]),
      headers: {
        Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (!response.ok) {
      if (response.status === 404) throw new HttpError(404, "Video not found.");
      if (response.status === 413) throw new HttpError(413, "Video too large. Choose a smaller file.");
      if (response.status === 429) throw new HttpError(429, "Upload limit reached. Finish or cancel an existing upload.");
      if ([400, 409, 415, 422].includes(response.status)) throw new HttpError(response.status, "The video service could not accept this operation. Check the upload state and try again.");
      throw new HttpError(502, "The video service is temporarily unavailable. Try again.");
    }
    if (path.endsWith("/delete-unused") && response.status !== 200) throw new Error("Incomplete removal response");
    const bodyText = await response.text();
    if (bodyText.length > 4_000_000) throw new Error("Invalid service response");
    if (!bodyText.trim()) return {};
    const data = JSON.parse(bodyText);
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Invalid service response");
    return data;
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(502, "The video service could not be reached. The upload can be retried.");
  }
}

export async function loadVideoPolicy(): Promise<VideoPolicy> {
  const policy = await videoRequest("/policy");
  if (!Number.isSafeInteger(policy.maxBytes) || (policy.maxBytes as number) < 1 ||
      !Array.isArray(policy.contentTypes) || !policy.contentTypes.length || policy.contentTypes.length > 128 ||
      policy.contentTypes.some((value) => typeof value !== "string" || !CONTENT_TYPE.test(value))) {
    throw new HttpError(502, "The video service returned an invalid upload policy.");
  }
  const duration = policy.maxDurationSeconds;
  if (duration !== undefined && (typeof duration !== "number" || !Number.isSafeInteger(duration) || duration <= 0)) {
    throw new HttpError(502, "The video service returned an invalid upload policy.");
  }
  return { maxBytes: policy.maxBytes as number, contentTypes: policy.contentTypes,
    ...(typeof duration === "number" ? { maxDurationSeconds: duration } : {}) };
}

export function parseVideoPreview(preview: Record<string, unknown>, expectedId: string): VideoPreview {
  if (preview.id !== expectedId) throw new HttpError(502, "The video service did not confirm the selected film.");
  const result: VideoPreview = {
    playbackUrl: deliveryUrl(preview.playbackUrl),
    ...(preview.posterUrl ? { posterUrl: deliveryUrl(preview.posterUrl) } : {}),
  };
  if (preview.expiresAt !== undefined) {
    if (!(typeof preview.expiresAt === "number" && Number.isSafeInteger(preview.expiresAt) && preview.expiresAt > 0) &&
        !(typeof preview.expiresAt === "string" && preview.expiresAt.length <= 64 && Number.isFinite(Date.parse(preview.expiresAt)))) {
      throw new HttpError(502, "The video service returned an invalid preview expiry.");
    }
    result.expiresAt = preview.expiresAt as string | number;
  }
  return result;
}

export function parsePublicFilm(data: Record<string, unknown>, expectedId: string) {
  const invalid = () => new HttpError(502, "The video publication could not be verified. This change was not published.");
  if (data.id !== expectedId || !UUID.test(expectedId) || data.status !== "published") throw invalid();
  const playbackUrl = deliveryUrl(data.playbackUrl);
  // Match the stored URL, before URL parsing can normalize noncanonical paths.
  const publicPath = /^https?:\/\/[^/?#]+(\/[^?#]*)$/;
  const path = publicPath.exec(playbackUrl)?.[1];
  const generation = path?.split("/")[4];
  const directory = `/public/anya/${expectedId}/${generation}`;
  if (!generation || !UUID.test(generation) || path !== `${directory}/master.m3u8`) throw invalid();
  if (data.posterUrl === undefined) return { playbackUrl };
  const posterUrl = deliveryUrl(data.posterUrl);
  if (publicPath.exec(posterUrl)?.[1] !== `${directory}/poster.jpg` ||
      new URL(posterUrl).origin !== new URL(playbackUrl).origin) throw invalid();
  return { playbackUrl, posterUrl };
}

export function parseVideoState(data: Record<string, unknown>): VideoState {
  if (typeof data.id !== "string" || !VIDEO_ID.test(data.id) ||
      !["uploading", "processing", "ready", "published", "failed"].includes(data.status as string)) {
    throw new HttpError(502, "The video service returned an invalid upload state.");
  }
  const result: VideoState = { id: data.id, status: data.status as VideoState["status"] };
  // An older service omits this marker. It never implies full publication readiness.
  if (result.status === "processing" && typeof data.previewReady === "boolean") result.previewReady = data.previewReady;
  const progress = parseProcessingProgress(data.progress);
  if (progress) result.progress = progress;
  if (typeof data.size === "number" && Number.isSafeInteger(data.size) && data.size > 0) result.size = data.size;
  if (data.partSize !== undefined) {
    if (!Number.isSafeInteger(data.partSize) || (data.partSize as number) < 1) throw new HttpError(502, "Invalid upload part size.");
    result.partSize = data.partSize as number;
  }
  if (data.parts !== undefined) result.parts = parseParts(data.parts);
  if (data.playbackUrl) result.playbackUrl = deliveryUrl(data.playbackUrl);
  if (data.posterUrl) result.posterUrl = deliveryUrl(data.posterUrl);
  if (result.status === "failed") {
    // Translate known admission failures without exposing arbitrary upstream text.
    const overlength = typeof data.error === "string" &&
      /^Video exceeds this project's [1-9]\d{0,4}-second duration limit\. Upload a shorter video\.$/.test(data.error);
    const oversize = data.error === "Video exceeds the safe native-resolution limit (4096 pixels per side and 8847360 pixels, before and after rotation/SAR). Upload a smaller export; the original is retained.";
    if (overlength || oversize) result.retryable = false;
    if (oversize) result.error = "Video resolution is too high. Upload a smaller export (up to 4096 × 2160, or the portrait equivalent).";
    else if (overlength) result.error = "Video too long. Upload a shorter version.";
    else result.error = "The original video could not be processed. Try another file.";
  }
  return result;
}

export function parseParts(value: unknown): { partNumber: number; etag: string }[] {
  if (!Array.isArray(value) || value.length > 10_000) throw new HttpError(400, "Invalid upload parts.");
  const seen = new Set<number>();
  return value.map((part) => {
    if (!part || !Number.isInteger(part.partNumber) || part.partNumber < 1 || part.partNumber > 10_000 ||
        seen.has(part.partNumber) || typeof part.etag !== "string" || !part.etag || part.etag.length > 256 ||
        /[\u0000-\u001f\u007f]/.test(part.etag)) throw new HttpError(400, "Invalid upload part.");
    seen.add(part.partNumber);
    return { partNumber: part.partNumber, etag: part.etag };
  });
}

export async function requireVideo(client: SupabaseClient, id: string): Promise<void> {
  if (!VIDEO_ID.test(id)) throw new HttpError(404, "Video not found.");
  const { data, error } = await client.from("anya_work_videos").select("id").eq("id", id).maybeSingle();
  databaseError(error);
  if (!data) throw new HttpError(404, "Video not found.");
}

export async function createVideo(client: SupabaseClient, userId: string, input: Record<string, unknown>, idempotencyKey?: string) {
  const filename = text(input.filename, "Filename", 255);
  if (/[\u0000-\u001f/\\]/.test(filename) || typeof input.contentType !== "string" || !CONTENT_TYPE.test(input.contentType) ||
      !Number.isSafeInteger(input.size) || (input.size as number) < 1) {
    throw new HttpError(400, "Choose a valid original video file.");
  }
  for (const key of [idempotencyKey, input.idempotencyKey]) {
    if (key !== undefined && (typeof key !== "string" || !/^[A-Za-z0-9:_-]{8,128}$/.test(key))) {
      throw new HttpError(400, "Invalid upload idempotency key.");
    }
  }
  if (idempotencyKey !== undefined && input.idempotencyKey !== undefined && idempotencyKey !== input.idempotencyKey) {
    throw new HttpError(400, "The upload idempotency keys do not match.");
  }
  const uploadKey = idempotencyKey ?? input.idempotencyKey as string | undefined;
  const fingerprint = input.fingerprint === undefined ? undefined : text(input.fingerprint, "File fingerprint", 200);
  const state = parseVideoState(await videoRequest("/videos", "POST", {
    filename, size: input.size, contentType: input.contentType, ...(fingerprint === undefined ? {} : { fingerprint }),
  }, uploadKey));
  if (!state.partSize) throw new HttpError(502, "The video service did not provide an upload part size.");
  const { error } = await client.from("anya_work_videos").upsert({ id: state.id, created_by: userId }, {
    onConflict: "id", ignoreDuplicates: true,
  });
  databaseError(error);
  return state;
}
