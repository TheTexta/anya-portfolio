import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { backendConfig, env } from "../cms/config.server";
import { HttpError } from "../cms/http.server";
import { devPublishedWorksEnabled, requirePublishing } from "./config.server";

export function publicClient(): SupabaseClient {
  let config: { url: string; key: string };
  if (devPublishedWorksEnabled()) {
    const url = env("SUPABASE_URL");
    const key = env("SUPABASE_ANON_KEY");
    if (!url || !key) throw new HttpError(503, "Local published Works need SUPABASE_URL and SUPABASE_ANON_KEY.");
    config = { url, key };
  } else {
    requirePublishing();
    config = backendConfig();
  }
  const { url, key } = config;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export function databaseError(error: { code?: string } | null): void {
  if (!error) return;
  if (error.code === "40001") throw new HttpError(409, "This project changed in another tab. Check the latest saved draft before trying again.");
  if (error.code === "55P03") throw new HttpError(409, "This project is being published. Wait a moment, then check the latest saved draft.");
  if (error.code === "P0002") throw new HttpError(404, "Project not found.");
  if (["23503", "23505", "23514", "22023", "22P02", "22001"].includes(error.code || "")) {
    throw new HttpError(400, "Check the content and categories. Categories still used by a draft or published project cannot be removed.");
  }
  throw new HttpError(503, "Project publishing is temporarily unavailable. Check the saved publication before retrying.");
}

export async function rpc<T>(client: SupabaseClient, name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await client.rpc(name, args);
  databaseError(error);
  return data as T;
}
