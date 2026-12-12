import assert from "node:assert/strict";
import { test } from "node:test";
import { parseVideoPreview, parseVideoState } from "../src/lib/publishing/video.server";
import { localVideoDiagnostics, localVideoDiagnosticsEnabled, videoMeasurementSummary } from "../src/lib/video-diagnostics";

test("early previews are an explicit boolean on processing only; older services remain compatible", () => {
  const state = { id: "original", status: "processing" };
  assert.deepEqual(parseVideoState(state), state);
  for (const previewReady of [true, false]) assert.deepEqual(parseVideoState({ ...state, previewReady }), { ...state, previewReady });
  for (const previewReady of ["true", 1, {}, null]) assert.deepEqual(parseVideoState({ ...state, previewReady }), state);
  for (const status of ["uploading", "failed", "ready", "published"]) {
    assert.equal(parseVideoState({ ...state, status, previewReady: true }).previewReady, undefined);
  }
  const preview = { playbackUrl: "https://private.example.test/video/360p.m3u8?signature=dummy", expiresAt: 1_800_000_000 };
  const response = { ...preview, id: state.id, previewReady: true, internalPath: "private" };
  assert.deepEqual(parseVideoPreview(response, state.id), preview);
  assert.equal(parseVideoPreview(response, state.id).posterUrl, undefined);
});

test("browser measurements require both development loopback and explicit opt-in; summaries exclude identity", () => {
  for (const hostname of ["localhost", "127.0.0.1", "[::1]"]) {
    assert.equal(localVideoDiagnosticsEnabled(true, { hostname, search: "?videoDiagnostics=1" }), true);
    assert.equal(localVideoDiagnosticsEnabled(false, { hostname, search: "?videoDiagnostics=1" }), false);
    for (const search of ["", "?videoDiagnostics=true", "?videoDiagnostics=0"]) {
      assert.equal(localVideoDiagnosticsEnabled(true, { hostname, search }), false);
    }
  }
  for (const hostname of ["anya.example.test", "localhost.evil.test", "192.168.1.2", "127.0.0.2"]) {
    assert.equal(localVideoDiagnosticsEnabled(true, { hostname, search: "?videoDiagnostics=1" }), false);
  }
  assert.equal(localVideoDiagnostics(), undefined); // no browser / Vite development gate
  const privateFields = { videoId: "private-id", playbackUrl: "https://private.example.test/?signature=secret", filename: "private.mov", error: "raw upstream failure" };
  const upload = videoMeasurementSummary({
    ...privateFields, durationMs: 1250, outcome: "completed", resumedParts: 1, retries: 2, completion: "confirmed",
  });
  assert.deepEqual(upload, { type: "upload", durationMs: 1250, outcome: "completed", resumedParts: 1, retries: 2, completion: "confirmed" });
  const frame = videoMeasurementSummary({ ...privateFields, type: "first-frame", durationMs: 32, intent: "autoplay" });
  assert.deepEqual(frame, { type: "first-frame", durationMs: 32, intent: "autoplay" });
  assert.deepEqual(videoMeasurementSummary({ ...privateFields, type: "rebuffer", durationMs: 350 }), { type: "rebuffer", durationMs: 350 });
  assert.deepEqual(videoMeasurementSummary({ ...privateFields, type: "playback-error", reason: "source-error" }), { type: "playback-error", reason: "source-error" });
  assert.doesNotMatch(JSON.stringify([upload, frame]), /private|secret|signature|failure/);
});
