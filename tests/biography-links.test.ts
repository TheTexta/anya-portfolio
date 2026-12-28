import assert from "node:assert/strict";
import { test } from "node:test";
import { automaticBiographyUrl, biographyDestination, biographyHref, type WorkIndex } from "../src/lib/cms/biography-links";
import { parseDocument } from "../src/lib/cms/content";
import { defaultDocument } from "../src/lib/cms/default-content";
import { DEFAULT_CATEGORIES } from "../src/lib/publishing/content";

const origin = "https://preview.example.test";
const [film, social, tvm] = DEFAULT_CATEGORIES;
const old = { slug: "previous", title: "Previous" };
const latest = { slug: "latest", title: "Latest" };
const filmIndex = (posts: WorkIndex["categories"][number]["posts"]): WorkIndex => ({
  categories: [{ ...film, posts }],
});

test("a category destination follows the ordered published catalogue for any phrase and origin", () => {
  const link = { ...defaultDocument.links[0]!, id: "any-phrase", href: automaticBiographyUrl(film.id) };
  const doc = parseDocument({ version: 1, segments: [{ text: "An arbitrary phrase", linkId: link.id }], links: [link] });
  assert.deepEqual(biographyDestination(doc.links[0]!, origin), { kind: "automatic", categoryId: film.id });
  assert.equal(biographyHref(link, filmIndex([latest, old]), origin), "/work/latest");
  assert.equal(biographyHref(link, filmIndex([old]), origin), "/work/previous");
  assert.equal(biographyHref(link, filmIndex([]), origin), undefined);
  assert.equal(biographyHref(link, null, origin), undefined);
  assert.equal(biographyHref(link, filmIndex([latest]), origin), "/work/latest");
  assert.equal(new URL(link.href).hash, "#all-projects");
});

test("legacy automatic destinations still follow their categories without capturing custom URLs", () => {
  for (const [link, category] of defaultDocument.links.map((link, i) => [link, [tvm, film, social][i]!] as const)) {
    const index = { categories: [{ ...category, posts: [latest] }] };
    assert.deepEqual(biographyDestination(link, origin), { kind: "automatic", categoryId: category.id });
    assert.equal(biographyHref(link, index, origin), "/work/latest");
    assert.equal(biographyHref({ ...link, id: "other-phrase" }, index, origin), link.href);
  }
  const href = "https://external.example/?biography-category=123#all-projects";
  assert.equal(biographyHref({ id: "custom", href }, filmIndex([]), origin), href);
});

test("pinned destinations preserve their path and never follow a substitute", () => {
  const link = { id: "pinned", href: `${origin}/work/previous/?source=bio#credits` };
  assert.equal(biographyHref(link, filmIndex([latest, old]), origin), "/work/previous/?source=bio#credits");
  assert.equal(biographyHref(link, filmIndex([latest]), origin), undefined);
  assert.equal(biographyHref(link, filmIndex([old, latest]), origin), "/work/previous/?source=bio#credits");
  assert.equal(biographyHref({ ...link, href: "https://another.example/work/previous" }, null, origin), "https://another.example/work/previous");
});

test("hidden link titles can be derived without changing an existing image or description", () => {
  const original = defaultDocument.links[0]!;
  const input = {
    ...defaultDocument,
    links: [{ ...original, title: "" }, ...defaultDocument.links.slice(1)],
  };
  assert.deepEqual(parseDocument(input).links[0], { ...original, title: "TVM President." });
  assert.deepEqual(parseDocument(defaultDocument), defaultDocument);
});
