import assert from "node:assert/strict";
import test from "node:test";
import { PublishingError, uploadPublishingImage } from "../src/scripts/publishing-api";

test("image upload reports transfer separately from confirmation and never retries uncertain writes", async () => {
  const original = globalThis.XMLHttpRequest;
  const requests: FakeRequest[] = [];
  class FakeRequest {
    upload: { onprogress?: (event: { lengthComputable: boolean; loaded: number; total: number }) => void; onload?: () => void } = {};
    status = 200; responseText = "{}"; timeout = 0;
    onload?: () => void; onerror?: () => void; ontimeout?: () => void; onabort?: () => void;
    method = ""; url = ""; body?: FormData;
    constructor() { requests.push(this); }
    open(method: string, url: string) { this.method = method; this.url = url; }
    send(body: FormData) { this.body = body; }
  }
  globalThis.XMLHttpRequest = FakeRequest as unknown as typeof XMLHttpRequest;
  try {
    const progress: (number | undefined)[] = [];
    const body = new FormData(); body.set("file", new Blob(["fixture"]));
    const pending = uploadPublishingImage(body, value => progress.push(value));
    const request = requests[0]!;
    assert.equal(request.method, "POST"); assert.equal(request.url, "/api/admin/publishing/images");
    assert.equal(request.body, body);
    request.upload.onprogress!({ lengthComputable: true, loaded: 5, total: 10 });
    request.upload.onload!();
    assert.deepEqual(progress, [50, undefined]);
    request.responseText = JSON.stringify({ id: "image-id", url: "/protected-image" }); request.onload!();
    assert.deepEqual(await pending, { id: "image-id", url: "/protected-image" });

    for (const fail of ["error", "timeout", "malformed", "null"] as const) {
      const uncertain = uploadPublishingImage(body, () => {});
      const last = requests.at(-1)!;
      if (fail === "error") last.onerror!();
      if (fail === "timeout") last.ontimeout!();
      if (fail === "malformed" || fail === "null") { last.responseText = fail === "null" ? "null" : "invalid"; last.onload!(); }
      await assert.rejects(uncertain, /check the library before uploading again/);
    }
    const expired = uploadPublishingImage(body, () => {});
    const last = requests.at(-1)!; last.status = 401; last.responseText = '{"error":"Ignored upstream detail"}'; last.onload!();
    await assert.rejects(expired, error => error instanceof PublishingError && error.status === 401 &&
      error.message.includes("Keep this tab open") && !error.message.includes("upstream"));
    assert.equal(requests.length, 6);
  } finally { globalThis.XMLHttpRequest = original; }
});
