import type { VideoPlayerMeasurement } from "./shared-video/player";
import type { VideoUploadMeasurement } from "./shared-video/upload";

type Measurement = VideoUploadMeasurement | VideoPlayerMeasurement;

export function localVideoDiagnosticsEnabled(development: boolean, location: Pick<Location, "hostname" | "search">): boolean {
  return development && ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname) &&
    new URLSearchParams(location.search).get("videoDiagnostics") === "1";
}

/** Project only measured fields, never file names, IDs, signed URLs or raw errors. */
export function videoMeasurementSummary(value: Measurement) {
  if ("type" in value) {
    if (value.type === "playback-error") return { type: value.type, reason: value.reason };
    return value.type === "first-frame"
      ? { type: value.type, durationMs: value.durationMs, intent: value.intent }
      : { type: value.type, durationMs: value.durationMs };
  }
  return {
    type: "upload", durationMs: value.durationMs, outcome: value.outcome,
    resumedParts: value.resumedParts, retries: value.retries, completion: value.completion,
  };
}

/** No buffer, storage or transmission. Reload without the flag to opt out. */
export function localVideoDiagnostics(): ((measurement: Measurement) => void) | undefined {
  if (!import.meta.env?.DEV || typeof window === "undefined" ||
      !localVideoDiagnosticsEnabled(true, window.location)) return;
  return (measurement) => {
    if (localVideoDiagnosticsEnabled(true, window.location)) {
      console.info("[Anya film diagnostics]", videoMeasurementSummary(measurement));
    }
  };
}
