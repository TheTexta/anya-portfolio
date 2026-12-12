import type { SupabaseClient } from "@supabase/supabase-js";
import { projectAccess } from "../shared-cms/access";
import { env } from "./config.server";
import { HttpError } from "./http.server";

/** Anya's existing RPC/RLS remains authoritative; shared enforcement is not enabled. */
export async function verifyEditor(client: SupabaseClient) {
  const { data: { user }, error } = await client.auth.getUser();
  if (error || !user) throw new HttpError(401, "Your session has ended. Sign in again before publishing.");
  const { data, error: membershipError } = await client.rpc("anya_is_editor");
  if (membershipError) throw new HttpError(503, "Editor access could not be checked. Try again shortly.");
  const mode = env("CMS_ACCESS_MODE");
  if (mode && mode !== "legacy" && mode !== "shadow") {
    throw new HttpError(503, "Editor access is not configured correctly. Ask the site owner to check the access mode.");
  }
  const allowed = await projectAccess("anya", mode, data === true,
    () => client.rpc("cms_has_access", { p_project: "anya" }));
  if (!allowed) throw new HttpError(403, "This account does not have access to Anya’s portfolio.");
  return user;
}
