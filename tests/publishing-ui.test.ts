import assert from "node:assert/strict";
import test from "node:test";
import { fromBodyBlocks, inlineToText, textToInline, toBodyBlocks } from "../src/scripts/publishing-blocks";
import { safeLink, type WorkBlock } from "../src/scripts/publishing-api";
import { fingerprintVideo, sameVideoFile } from "../src/scripts/publishing-videos";
import { transferVideo, type MultipartVideoState } from "../src/lib/shared-video/upload";

test("BlockNote adapters round-trip ordered text, UTF-16 links, and media metadata", () => {
  const blocks: WorkBlock[] = [
    { type: "heading", text: "A film project" },
    { type: "paragraph", text: "Watch 🎬 TVM.", links: [{ start: 9, end: 12, href: "https://tvmtelevision.com/" }] },
    { type: "image", assetId: "image-id", url: "/private/image-id", alt: "Anya behind the camera.", caption: "On set." },
    { type: "video", videoId: "video-id", caption: "Original film.", playbackUrl: "https://media.example.test/master.m3u8", posterUrl: "https://media.example.test/poster.jpg" },
    { type: "paragraph", text: "After the screening." },
  ];
  assert.deepEqual(fromBodyBlocks(toBodyBlocks(blocks)), blocks);
});

test("inline links retain surrogate-pair offsets and consecutive same-address text", () => {
  const text = "🎥 Watch the film";
  const links = [{ start: 3, end: text.length, href: "https://example.com/film" }];
  assert.deepEqual(inlineToText(textToInline(text, links)), { text, links });
  assert.deepEqual(inlineToText([
    { type: "link", href: "https://example.com/", content: [{ type: "text", text: "Watch ", styles: {} }] },
    { type: "link", href: "https://example.com/", content: [{ type: "text", text: "here", styles: {} }] },
  ]), { text: "Watch here", links: [{ start: 0, end: 10, href: "https://example.com/" }] });
});

test("nested keyboard-created blocks serialize in reading order without losing media identity", () => {
  assert.deepEqual(fromBodyBlocks([{
    type: "paragraph", content: [{ type: "text", text: "Before", styles: {} }],
    children: [{ type: "image", props: { assetId: "asset-1", alt: "A still.", caption: "Film still." } }],
  }]), [
    { type: "paragraph", text: "Before" },
    { type: "image", assetId: "asset-1", alt: "A still.", caption: "Film still." },
  ]);
});

test("link controls reject executable URLs and addresses with credentials", () => {
  for (const value of ["javascript:alert(1)", "data:text/html,test", "https://user:password@example.test", "https://example.test\\evil", "https://example.test/a b"]) {
    assert.equal(safeLink(value), undefined);
  }
  assert.equal(safeLink("https://example.test/film"), "https://example.test/film");
});

test("video resumption verifies sampled bytes as well as file metadata", async () => {
  const options = { type: "video/mp4", lastModified: 1234567890 };
  const first = new File([new Uint8Array(160 * 1024).fill(1)], "original.mp4", options);
  const matching = new File([new Uint8Array(160 * 1024).fill(1)], "original.mp4", options);
  const differentBytes = new Uint8Array(160 * 1024).fill(1);
  differentBytes[differentBytes.length - 1] = 2;
  const changed = new File([differentBytes], "original.mp4", options);
  const metadata = (file: File) => ({ name: file.name, size: file.size, type: file.type, lastModified: file.lastModified });
  assert.equal(sameVideoFile(metadata(first), metadata(changed)), true);
  assert.equal(await fingerprintVideo(first), await fingerprintVideo(matching));
  assert.notEqual(await fingerprintVideo(first), await fingerprintVideo(changed));
  assert.match(await fingerprintVideo(first), /^sha256:[a-f0-9]{64}$/);
});

test("shared multipart transfer resumes confirmed parts, retries fresh URLs, and completes without ETags", async () => {
  const requested: number[] = [];
  const transferred: number[] = [];
  const progress: number[] = [];
  let failedSecondPart = false;
  let completions = 0;
  const result = await transferVideo({
    file: new Blob(["abcdefghij"]), videoId: "video-1",
    proxy: {
      getState: async () => ({ id: "video-1", status: "uploading", partSize: 4, parts: [{ partNumber: 1 }] }),
      getPartUrl: async (_id, partNumber) => { requested.push(partNumber); return `https://upload.example.test/${partNumber}`; },
      complete: async () => { completions++; return { id: "video-1", status: "processing" }; },
    },
    putPart: async (url, part, onProgress) => {
      const number = Number(url.split("/").at(-1));
      if (number === 2 && !failedSecondPart) { failedSecondPart = true; throw new Error("Connection interrupted"); }
      transferred.push(number); onProgress(1);
      assert.equal(await part.text(), number === 2 ? "efgh" : "ij");
    },
    onProgress: ({ percentage }) => progress.push(percentage),
  });
  assert.deepEqual(requested, [2, 2, 3]);
  assert.deepEqual(transferred, [2, 3]);
  assert.equal(completions, 1);
  assert.equal(result.status, "processing");
  assert.equal(progress[0], 40);
  assert.equal(progress.at(-1), 100);
});

test("shared transfer cancellation prevents later part requests and completion", async () => {
  const controller = new AbortController();
  let partRequests = 0;
  let completions = 0;
  await assert.rejects(transferVideo({
    file: new Blob(["abcdefgh"]), videoId: "video-2", signal: controller.signal,
    proxy: {
      getState: async () => ({ id: "video-2", status: "uploading", partSize: 4 }),
      getPartUrl: async () => { partRequests++; return "https://upload.example.test/part"; },
      complete: async () => { completions++; return { id: "video-2", status: "processing" }; },
    },
    putPart: async () => { controller.abort(); throw new DOMException("Stopped", "AbortError"); },
  }), { name: "AbortError" });
  assert.equal(partRequests, 1);
  assert.equal(completions, 0);
});

test("shared transfer checks an ambiguous completion response instead of completing twice", async () => {
  let reads = 0;
  let completions = 0;
  const result = await transferVideo({
    file: new Blob(["film"]), videoId: "video-3",
    proxy: {
      getState: async (): Promise<MultipartVideoState> => ++reads === 1
        ? { id: "video-3", status: "uploading", partSize: 4, parts: [{ partNumber: 1 }] }
        : { id: "video-3", status: "processing" },
      getPartUrl: async () => { throw new Error("Already uploaded"); },
      complete: async () => { completions++; throw new Error("Lost response"); },
    },
    putPart: async () => { throw new Error("Already uploaded"); },
  });
  assert.equal(result.status, "processing");
  assert.equal(completions, 1);
  assert.equal(reads, 2);
});
