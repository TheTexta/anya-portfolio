import type { SupabaseClient } from "@supabase/supabase-js";
import { invalidatePublicPortfolioCopy, serviceClient } from "./backend.server";
import { biographyDestination, biographyHref, type WorkIndex } from "./biography-links";
import { env } from "./config.server";
import { contactLinkErrors, defaultContact, missingContactLinks } from "./contact";
import { internationalHostname, parseContact, parseDocument, type ContactContent, type PortfolioDocument, type PortfolioRecord } from "./content";
import { HttpError } from "./http.server";
import { publishingEnabled, requirePublishing } from "../publishing/config.server";
import { loadReviewSnapshot, parseCatalogueRevision } from "../publishing/impact.server";
import { caseStudiesFromPublications } from "../publishing/public.server";
import { uploadAsset } from "../publishing/storage.server";

type HomepageState = { draft: PortfolioRecord; published: PortfolioRecord; hasResume: boolean };
type ExpectedRevisions = { revision: number; publishedRevision: number };
type HistoryVersion = Pick<PortfolioRecord, "revision" | "updated_at">;
type HistoryPage = { versions: HistoryVersion[]; nextBefore: number | null };
type HomepageReview = ExpectedRevisions & {
  catalogueRevision: string;
  selected: { title: string; label: string }[];
  biography: { phrase: string; before: string | null; after: string | null }[];
};

export const homepageConflict = "The homepage changed in another tab. Review the latest saved version before publishing.";
const unavailableProject = "A selected project is no longer published. Choose another or clear its slot.";
export const homepageUnavailable = "The homepage request could not be confirmed. Check the latest saved version before retrying.";

export function homepageRevision(value: unknown): number {
  if (!isRevision(value)) {
    throw new HttpError(400, "Reload the homepage editor to get the current version.");
  }
  return value;
}

function isRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 2_147_483_647;
}

function historyVersion(value: unknown): HistoryVersion {
  if (!value || typeof value !== "object" || !("revision" in value && "updated_at" in value) ||
      !isRevision(value.revision) || (typeof value.updated_at !== "string" && value.updated_at !== null)) {
    throw new HttpError(503, homepageUnavailable);
  }
  return { revision: value.revision, updated_at: value.updated_at };
}

function record(value: unknown): PortfolioRecord {
  if (!value || typeof value !== "object" || !("document" in value)) throw new HttpError(503, homepageUnavailable);
  try {
    return { ...historyVersion(value), document: parseDocument(value.document) };
  } catch {
    throw new HttpError(503, homepageUnavailable);
  }
}

function state(value: unknown): HomepageState {
  if (!value || typeof value !== "object" || !("draft" in value && "published" in value && "hasResume" in value) ||
      typeof value.hasResume !== "boolean") throw new HttpError(503, homepageUnavailable);
  return { draft: record(value.draft), published: record(value.published), hasResume: value.hasResume };
}

async function homepageRpc(client: SupabaseClient, name: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const { data, error } = await client.rpc(name, args);
  if (!error) return data;
  switch (error.code) {
    case "42501": throw new HttpError(403, "This account does not have access to Anya’s portfolio.");
    case "40001":
    case "55P03": throw new HttpError(409, homepageConflict);
    case "PT412": throw new HttpError(412, "Published projects changed. Close this review and review the homepage changes again.");
    case "PT428": throw new HttpError(428, "An international domain needs validation. Check the biography links before continuing.");
    case "P0002": throw new HttpError(404, "This homepage version could not be found.");
    case "23503": throw new HttpError(400, unavailableProject);
    case "23514": throw new HttpError(400, "Check the Contact links and selected work before publishing.");
    case "22023":
    case "22P02": throw new HttpError(400, "Check the homepage content and uploaded files, then try again.");
  }
  throw new HttpError(503, homepageUnavailable);
}

export async function readHomepage(client: SupabaseClient): Promise<HomepageState> {
  return state(await homepageRpc(client, "anya_homepage_get"));
}

export async function homepageHistory(client: SupabaseClient, before: number | null): Promise<HistoryPage> {
  const result = await homepageRpc(client, "anya_homepage_history", { p_before: before });
  if (!result || typeof result !== "object" || !("versions" in result && "nextBefore" in result) ||
      !Array.isArray(result.versions) || (result.nextBefore !== null && !isRevision(result.nextBefore))) {
    throw new HttpError(503, homepageUnavailable);
  }
  return { versions: result.versions.map(historyVersion), nextBefore: result.nextBefore };
}

export async function homepageHistoryVersion(client: SupabaseClient, revision: number): Promise<PortfolioRecord> {
  const version = await homepageRpc(client, "anya_homepage_history_version", { p_revision: revision });
  try {
    return record(version);
  } catch {
    throw new HttpError(422, "This saved revision could not be read. Choose another revision.");
  }
}

export async function saveHomepage(client: SupabaseClient, revision: number, document: PortfolioDocument): Promise<HomepageState> {
  const save = () => homepageRpc(client, "anya_homepage_save", { p_revision: revision, p_document: document });
  try {
    return state(await save());
  } catch (error) {
    if (!(error instanceof HttpError) || error.status !== 428) throw error;
    await attestInternationalHosts(document);
    return state(await save());
  }
}

async function attestInternationalHosts(document: PortfolioDocument) {
  const hosts = new Set<string>();
  for (const { href } of document.links) {
    const hostname = internationalHostname(href);
    if (hostname) hosts.add(hostname);
  }
  if (!hosts.size || !env("SUPABASE_SERVICE_ROLE_KEY")) {
    throw new HttpError(428, "The server cannot validate new international domains yet. Change the link or contact the site owner.");
  }
  try {
    const { error } = await serviceClient().rpc("anya_homepage_attest_hosts", { p_hosts: [...hosts] });
    if (!error) return;
  } catch {
    // The first save rolled back. Only hostname validation could have completed.
  }
  throw new HttpError(428, "Could not validate the international domain. Change the link or try saving again.");
}

export async function restoreHomepage(client: SupabaseClient, revision: number, sourceRevision: number): Promise<HomepageState> {
  await homepageHistoryVersion(client, sourceRevision);
  return state(await homepageRpc(client, "anya_homepage_restore", { p_revision: revision, p_source_revision: sourceRevision }));
}

function requireExpected(current: HomepageState, expected: ExpectedRevisions) {
  if (current.draft.revision !== expected.revision || current.published.revision !== expected.publishedRevision) {
    throw new HttpError(409, homepageConflict);
  }
}

function requireContactLinks(contact: ContactContent, hasResume: boolean) {
  const errors = missingContactLinks(contact.message, hasResume);
  if (errors.length) throw new HttpError(400, errors.map(word => contactLinkErrors[word]).join(" "));
}

function biographyDestinations(document: PortfolioDocument, index: WorkIndex | null, origin: string) {
  const links = new Map(document.links.map(link => [link.id, link]));
  const projectBySlug = new Map(index?.categories.flatMap(group => group.posts.map(post => [post.slug, post] as const)));
  const phrases = new Map<string, { phrase: string; destination: string }>();
  for (const { text, linkId } of document.segments) {
    if (!linkId) continue;
    const previous = phrases.get(linkId);
    if (previous) {
      previous.phrase += ` … ${text}`;
      continue;
    }
    const link = links.get(linkId)!;
    const destination = biographyDestination(link, origin);
    const href = biographyHref(link, index, origin);
    let description: string;
    switch (destination.kind) {
      case "automatic": {
        const category = index?.categories.find(group => group.id === destination.categoryId);
        const name = category?.name ?? "saved category";
        description = href
          ? `Automatic (${name}): ${category?.posts[0]?.title} (${href})`
          : `Automatic (${name}): Unavailable. The phrase appears as plain text.`;
        break;
      }
      case "project":
        description = href
          ? `${projectBySlug.get(destination.slug)?.title ?? destination.slug} (${href})`
          : `Unavailable project (${destination.path}). The phrase appears as plain text.`;
        break;
      case "custom":
        description = `Custom URL: ${destination.href}`;
        break;
    }
    phrases.set(linkId, { phrase: text, destination: description });
  }
  return phrases;
}

function biographyReview(draft: PortfolioDocument, live: PortfolioDocument, index: WorkIndex | null, origin: string) {
  const before = biographyDestinations(live, index, origin);
  const after = biographyDestinations(draft, index, origin);
  return [
    ...Array.from(after, ([id, { phrase, destination }]) => ({
      phrase, before: before.get(id)?.destination ?? null, after: destination,
    })),
    ...Array.from(before).flatMap(([id, { phrase, destination }]) =>
      after.has(id) ? [] : [{ phrase, before: destination, after: null }]),
  ];
}

export async function reviewHomepage(client: SupabaseClient, origin: string): Promise<HomepageReview> {
  const { draft, published } = await readHomepage(client);
  const revisions = { revision: draft.revision, publishedRevision: published.revision };
  if (!publishingEnabled()) {
    const catalogueRevision = parseCatalogueRevision(await homepageRpc(client, "anya_homepage_catalogue_revision"));
    return { ...revisions, catalogueRevision, selected: [], biography: biographyReview(draft.document, published.document, null, origin) };
  }
  const slots = draft.document.caseStudies;
  const snapshot = await loadReviewSnapshot(serviceClient(), slots?.flatMap(({ slug }) => slug ? [slug] : []) ?? []);
  if (snapshot.publishedRevision !== published.revision) throw new HttpError(409, homepageConflict);
  const selected = caseStudiesFromPublications(slots, snapshot.index, snapshot.selected)
    .map(({ title, label }) => ({ title, label }));
  return {
    ...revisions, catalogueRevision: snapshot.catalogueRevision, selected,
    biography: biographyReview(draft.document, published.document, snapshot.index, origin),
  };
}

export async function publishHomepage(client: SupabaseClient, expected: ExpectedRevisions, catalogue: unknown): Promise<HomepageState> {
  const catalogueRevision = parseCatalogueRevision(catalogue);
  const current = await readHomepage(client);
  requireExpected(current, expected);
  const { document } = current.draft;
  requireContactLinks(document.contact ?? defaultContact, current.hasResume);
  if (JSON.stringify(document.caseStudies) !== JSON.stringify(current.published.document.caseStudies)) {
    requirePublishing();
    const added = document.caseStudies?.flatMap(({ slug }) =>
      slug && !current.published.document.caseStudies?.some(slot => slot.slug === slug) ? [slug] : []) ?? [];
    if (added.length) {
      const { data, error } = await client.from("anya_work_published_posts").select("slug").in("slug", added);
      if (error) throw new HttpError(503, "Could not check published projects. Try again.");
      if (!added.every(slug => data?.some(post => post.slug === slug))) throw new HttpError(412, unavailableProject);
    }
  }
  invalidatePublicPortfolioCopy();
  try {
    return state(await homepageRpc(client, "anya_homepage_publish_reviewed", {
      p_revision: expected.revision, p_published_revision: expected.publishedRevision, p_catalogue_revision: catalogueRevision,
    }));
  } finally {
    // The write may have succeeded even if its response was lost.
    invalidatePublicPortfolioCopy();
  }
}

type ResumeChange = { kind: "resume"; file: File } | { kind: "withdraw" };

export async function changeHomepageResume(
  current: HomepageState, expected: ExpectedRevisions, userId: string, change: ResumeChange, readContact: () => unknown,
): Promise<HomepageState> {
  requirePublishing();
  requireExpected(current, expected);
  if (!current.hasResume && change.kind === "withdraw") throw new HttpError(409, homepageConflict);
  let contact: ContactContent | null = null;
  if (!current.hasResume || change.kind === "withdraw") {
    contact = parseContact(readContact());
    requireContactLinks(contact, change.kind === "resume");
  } else if (missingContactLinks((current.published.document.contact ?? defaultContact).message, true).length) {
    throw new HttpError(400, "Publish Contact with email, LinkedIn and résumé in the paragraph before replacing this legacy PDF.");
  }
  const client = serviceClient();
  const asset = change.kind === "resume" ? await uploadAsset(client, userId, change.file, "pdf") : null;
  invalidatePublicPortfolioCopy();
  try {
    return state(await homepageRpc(client, "anya_homepage_resume", {
      p_revision: expected.revision,
      p_published_revision: expected.publishedRevision,
      p_contact: contact,
      p_asset: asset?.id ?? null,
      p_user: userId,
    }));
  } finally {
    invalidatePublicPortfolioCopy();
  }
}
