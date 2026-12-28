import { cmsEnabled, env } from "../cms/config.server";
import { HttpError } from "../cms/http.server";

export function publishingEnabled(): boolean {
  return cmsEnabled() && env("ANYA_PUBLISHING_ENABLED") === "true";
}

export function devPublishedWorksEnabled(): boolean {
  // Keep the literal Vite gate: a runtime flag must never enable this in a build.
  return typeof import.meta.env !== "undefined" && import.meta.env.DEV &&
    env("ANYA_DEV_PUBLISHED_WORKS") === "true";
}

export function publishedWorksEnabled(): boolean {
  return publishingEnabled() || devPublishedWorksEnabled();
}

export function requirePublishing(): void {
  if (!publishingEnabled()) throw new HttpError(503, "Project publishing is not configured yet. Ask the site owner to finish setup.");
}
