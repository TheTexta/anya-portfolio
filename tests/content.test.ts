import assert from "node:assert/strict";
import { test } from "node:test";
import { parseContact, parseDocument, safeLink, serializedForHtml } from "../src/lib/cms/content";
import { contactParts, defaultContact, missingContactLinks } from "../src/lib/cms/contact";
import { defaultDocument } from "../src/lib/cms/default-content";
import { fromEditorDocument, toEditorDocument } from "../src/lib/cms/editor";

test("the seed and editor round trip preserve the current paragraph and link metadata", () => {
  const content = parseDocument(defaultDocument);
  assert.deepEqual(content, defaultDocument);
  assert.deepEqual(fromEditorDocument(toEditorDocument(content)), content);
});

test("case studies keep their order and allow empty slots but reject invalid references and labels", () => {
  const slots = [{label: "Film", slug: "first-film"}, {label: "News", slug: null}, {label: "TV", slug: "show-2"}];
  const parse = (caseStudies: unknown) => parseDocument({ ...defaultDocument, caseStudies }).caseStudies;
  assert.deepEqual(parse(slots), slots);
  assert.throws(() => parse(slots.slice(1)));
  for (const invalid of [{slug: "first-film"}, {slug: "../draft"}, {slug: ""}, {label: "  "}, {label: "a".repeat(41)}]) {
    assert.throws(() => parse([slots[0], slots[1], {...slots[2], ...invalid}]));
  }
});

test("linked text is structural, not substring matching", () => {
  const doc = structuredClone(defaultDocument);
  doc.segments = [{ text: "TVM " }, { text: "TVM", linkId: "tvm" }, { text: " 🖤 Anya’s work" }];
  doc.links = doc.links.slice(0, 1);
  assert.deepEqual(parseDocument(doc).segments, doc.segments);
});

test("unsafe destinations and arbitrary image URLs are rejected", () => {
  for (const href of ["javascript:alert(1)", "data:text/html,hi", "//example.com", "https://user:pass@example.com", "file:///etc/passwd"]) {
    assert.throws(() => safeLink(href));
  }
  assert.equal(safeLink("https://example.com/path?q=hello"), "https://example.com/path?q=hello");
  assert.throws(() => safeLink(`https://example.com/${"é".repeat(350)}`));
  const normalized = safeLink(`https://example.com/${"é".repeat(300)}`);
  assert.equal(safeLink(normalized), normalized);
  assert.equal(safeLink("https://example.com/^|?q=^|#^|"), "https://example.com/%5E%7C?q=^|#^|");
  for (const char of ["^", "|"]) assert.throws(() => safeLink(`https://example.com/${char.repeat(700)}`));
  const doc = structuredClone(defaultDocument);
  Object.assign(doc.links[0]!, { image: { kind: "url", id: "https://internal.invalid" } });
  assert.throws(() => parseDocument(doc));
});

test("missing, duplicate, orphaned links and excessive content are rejected", () => {
  const doc = structuredClone(defaultDocument);
  doc.links.push(doc.links[0]!);
  assert.throws(() => parseDocument(doc));
  doc.links.pop();
  doc.segments[1]!.linkId = "missing";
  assert.throws(() => parseDocument(doc));
  doc.segments = [{ text: "Unlinked paragraph" }];
  assert.throws(() => parseDocument(doc));
  doc.links = [];
  doc.segments = [{ text: " " }];
  assert.throws(() => parseDocument(doc));
  doc.segments = [{ text: "x".repeat(20001) }];
  assert.throws(() => parseDocument(doc));
});

test("HTML-like copy stays text and cannot break out of serialized initial data", () => {
  const doc = structuredClone(defaultDocument);
  doc.segments[0]!.text = '</script><img src=x onerror="alert(1)">';
  assert.equal(parseDocument(doc).segments[0]!.text, doc.segments[0]!.text);
  assert(!serializedForHtml(doc).includes("<"));
  assert.deepEqual(JSON.parse(serializedForHtml(doc)), doc);
});

test("Contact accepts short copy and enforces the 600-character maximum on writes", () => {
  const short = { ...defaultContact, message: "Email or LinkedIn." };
  assert.deepEqual(parseContact(short), short);
  assert.deepEqual(missingContactLinks(short.message, false), []);
  const full = { ...short, message: short.message.padEnd(600, "!") };
  assert.deepEqual(parseContact(full), full);
  assert.throws(() => parseContact({ ...full, message: full.message + "!" }), /no more than 600 characters/);
});

test("Contact publication and rendering use the same standalone link words", () => {
  for (const [message, hasResume, missing] of [
    ["Find me on LinkedIn.", false, ["email"]],
    ["Please email.", false, ["linkedin"]],
    ["Emailing or notLinkedIn.", false, ["email", "linkedin"]],
    ["email² LinkedIn résumé²", true, ["email", "résumé"]],
    ["email LinkedIn\u0303", false, ["linkedin"]],
    ["email@example.org; @LinkedIn; my_résumé.", true, ["email", "linkedin", "résumé"]],
  ] as const) {
    assert.deepEqual(missingContactLinks(message, hasResume), missing);
  }
  const resume = "RÉSUMÉ".normalize("NFD");
  const message = `Try (EMAIL), “LinkedIn” or my ${resume}.`;
  const contact = { ...defaultContact, message };
  const parts = contactParts(contact, true);
  assert.deepEqual(missingContactLinks(message, true), []);
  assert.deepEqual(parts.filter(part => part.href), [
    { text: "EMAIL", href: `mailto:${defaultContact.email}` },
    { text: "LinkedIn", href: defaultContact.linkedin },
    { text: resume, href: "/resume" },
  ]);
  assert.equal(parts.map(part => part.text).join(""), message);
});

test("only the supplied Contact paragraph adapts when the résumé PDF becomes available", () => {
  assert.deepEqual(missingContactLinks(defaultContact.message, true), []);
  assert.equal(contactParts(defaultContact, true).find(part => part.href === "/resume")?.text, "résumé");
  assert.equal(contactParts(defaultContact, false).map(part => part.text).join(""), defaultContact.message);

  const legacy = { ...defaultContact, message: "Find me on LinkedIn." };
  assert.deepEqual(parseDocument({ ...defaultDocument, contact: legacy }).contact, legacy);
  assert.deepEqual(missingContactLinks(legacy.message, true), ["email", "résumé"]);
  const legacyParts = contactParts(legacy, true);
  assert.equal(legacyParts.map(part => part.text).join(""), legacy.message);
  assert(!legacyParts.some(part => part.href === "/resume"));

  const placed = { ...defaultContact, message: "Reach out by email or LinkedIn, or see my résumé." };
  for (const hasResume of [false, true]) {
    const parts = contactParts(placed, hasResume);
    assert.deepEqual(missingContactLinks(placed.message, hasResume), []);
    assert.equal(parts.map(part => part.text).join(""), placed.message);
    assert.equal(parts.some(part => part.href === "/resume"), hasResume);
  }
});
