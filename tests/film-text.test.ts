import test from "node:test";
import assert from "node:assert/strict";
import { parseBlocks } from "../src/lib/publishing/content";
import { fromBodyBlocks, toBodyBlocks } from "../src/scripts/publishing-blocks";
import { describeDraft, describePublication, describePublicationImpact } from "../src/scripts/publishing-review";

const vtt = "WEBVTT\n\nNOTE Edit 1\n\n1\n00:00:01.000 --> 00:00:02.250 align:start\nBonjour\nà tous.";
const track = {kind: "subtitles", language: "fr-CA", vtt};
const film = {type: "video", videoId: "film", caption: "On location", track, transcript: "Bonjour\nà tous."};

test("CMS-027: publication review distinguishes same-title destinations and lists the supplied film alternatives", () => {
  const draft = { title: "Interview", blocks: parseBlocks([film]), projectDetails: { role: "Producer" }, categoryId: "film" };
  const summary = describePublication(draft, "new", "Film", false);
  assert.match(summary, /Public address: \/work\/new/);
  assert.match(summary, /Block 1: subtitles \(fr-CA\), transcript/);
  assert.doesNotMatch(summary, /Bonjour|replaces the version/);
  const impact = describePublicationImpact({
    categoryName: "Film", review: { publishedRevision: 1, catalogueRevision: "2" },
    placements: [{ slug: "new", title: "", slot: 1, before: null, after: "Lead", label: "Featured" }],
    biography: [{ phrase: "See my work", automatic: true,
      before: { title: "Interview", slug: "old" }, after: { title: "", slug: "new" } }],
  }, "new", draft.title);
  assert.match(impact[0], /Interview \(Featured\).*Hidden → Lead/);
  assert.match(impact[1], /See my work.*newest in category.*\/work\/old.*\/work\/new/);
});

test("PLAYER-021/022: timed text and transcripts round-trip independently, without accepting a remote source", () => {
  const blocks = parseBlocks([{...film, track: {...track, src: "https://example.test/"}}, {type: "video", videoId: "film", transcript: "Text only"}]);
  assert.deepEqual(blocks[0], film);
  assert.deepEqual(fromBodyBlocks(toBodyBlocks(blocks)), blocks);
  const review = describeDraft({title: "Film", categoryId: null, blocks}, () => "");
  assert.ok(review.includes(vtt));
  assert.ok(review.includes("Transcript: Text only"));
  assert.ok(!review.includes("example.test"));
});

test("PLAYER-021: reject invalid languages, tracks, missing or reversed cues and oversized posts", () => {
  for (const invalid of [null, {...track, language:"??"}, {...track, kind:"metadata"},
    ...["WEBVTT", "bad\n\n" + vtt, "WEBVTT\n\n00:04.500 --> 00:03.000\nHi", "WEBVTT\n\n00:00.000 --> 00:08.000",
      `${vtt}\n00:04.000 --> 00:05.000\nOops`].map(vtt => ({...track, vtt}))]) {
    assert.throws(() => parseBlocks([{...film, track: invalid}]));
  }
  assert.throws(() => parseBlocks([{...film, transcript: "a".repeat(80000)}]), /project is too long/);
});

test("PLAYER-021: preserve WebVTT style and region blocks before the first cue", () => {
  const preamble = "STYLE\n::cue { color: white; }\n\nREGION\nid:bottom\nwidth:80%";
  const cue = "00:00.000 --> 00:02.000 region:bottom\nBonjour";
  const authored = { ...film, track:{ ...track, vtt:`WEBVTT\n\n${preamble}\n\n${cue}` } };
  assert.deepEqual(parseBlocks([authored]), [authored]);
  for (const body of [preamble, `${cue}\n\n${preamble}`]) {
    assert.throws(() => parseBlocks([{...film,track:{...track,vtt:`WEBVTT\n\n${body}`}}]), /WebVTT/);
  }
});
