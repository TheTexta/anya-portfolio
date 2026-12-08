import { cmsEnabled, env } from "../cms/config.server";
import { HttpError } from "../cms/http.server";

export function publishingEnabled(): boolean {
  return cmsEnabled() && env("ANYA_PUBLISHING_ENABLED") === "true";
}

export function requirePublishing(): void {
  if (!publishingEnabled()) throw new HttpError(503, "Work publishing is not configured yet. The existing paragraph editor is unchanged.");
}
