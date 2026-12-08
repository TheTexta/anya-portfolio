import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { backendConfig } from "../cms/config.server";
import { HttpError } from "../cms/http.server";
import { requirePublishing } from "./config.server";

export function publicClient(): SupabaseClient {
  requirePublishing();
  const { url, key } = backendConfig();
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function databaseError(error: { code?: string } | null): void {
  if (!error) return;
  if (error.code === "40001") throw new HttpError(409, "This post changed in another tab. Reload before saving or publishing.");
  if (error.code === "55P03") throw new HttpError(409, "This post is being published. Wait a moment, then reload.");
  if (error.code === "P0002") throw new HttpError(404, "Post not found.");
  if (["23503", "23505", "23514", "22023", "22P02", "22001"].includes(error.code || "")) {
    throw new HttpError(400, "Check the content and categories. Categories still used by a draft or published post cannot be removed.");
  }
  throw new HttpError(503, "Work publishing is temporarily unavailable. Reload to check the saved publication before retrying.");
}

export async function rpc<T>(client: SupabaseClient, name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await client.rpc(name, args);
  databaseError(error);
  return data as T;
}
