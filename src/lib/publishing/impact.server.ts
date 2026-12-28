import type { SupabaseClient } from "@supabase/supabase-js";
import { biographyDestination } from "../cms/biography-links";
import { parseDocument, type PortfolioDocument } from "../cms/content";
import { HttpError } from "../cms/http.server";
import { identifier, revision } from "./content";
import { rpc } from "./database.server";
import { biographyHref, caseStudiesFromPublications, type FeaturedPublication, type WorkIndex } from "./public.server";

type Project = WorkIndex["categories"][number]["posts"][number];
type ReviewRevisions = { publishedRevision: number; catalogueRevision: string };
type ReviewSnapshot = ReviewRevisions & { document: unknown; index: WorkIndex; selected: FeaturedPublication[] };

export function parseCatalogueRevision(value: unknown): string {
  if (typeof value !== "string" || !/^(0|[1-9][0-9]{0,18})$/.test(value)) {
    throw new HttpError(400, "Open a fresh publication review before confirming.");
  }
  return value;
}

export function parseReviewRevisions(value: unknown): ReviewRevisions {
  if (!value || typeof value !== "object" || !("publishedRevision" in value && "catalogueRevision" in value)) {
    throw new HttpError(400, "Open a fresh publication review before confirming.");
  }
  return { publishedRevision: revision(value.publishedRevision), catalogueRevision: parseCatalogueRevision(value.catalogueRevision) };
}

export async function loadReviewSnapshot(client: SupabaseClient, slugs?: string[]): Promise<ReviewSnapshot> {
  const snapshot = await rpc<ReviewSnapshot | null>(client, "anya_work_review_snapshot", slugs ? { p_slugs: slugs } : {});
  if (!snapshot) throw new HttpError(503, "Could not check published projects. Try again.");
  return snapshot;
}

export function projectPublicationImpact({
  document, index, selected, slug, categoryId, origin,
}: {
  document: PortfolioDocument; index: WorkIndex; selected: (Project & { label: string })[];
  slug: string; categoryId: string; origin: string;
}) {
  const after: WorkIndex = {
    categories: index.categories.map(group => {
      const posts = group.posts.filter(post => post.slug !== slug);
      // Republishing refreshes the publication date, even when the slug stays.
      return { ...group, posts: group.id === categoryId ? [{ slug, title: "" }, ...posts] : posts };
    }),
  };
  const projectFor = (href: string | undefined, catalogue: WorkIndex) => {
    const match = href?.match(/^\/work\/([^/?#]+)\/?(?:[?#]|$)/);
    return match ? catalogue.categories.flatMap(group => group.posts).find(post => post.slug === match[1]) : undefined;
  };
  const links = new Map(document.links.map(link => [link.id, link]));
  const phrases: { id: string; text: string }[] = [];
  let continuing: typeof phrases[number] | undefined;
  for (const segment of document.segments) {
    if (!segment.linkId) continuing = undefined;
    else if (continuing?.id === segment.linkId) continuing.text += segment.text;
    else {
      continuing = { id: segment.linkId, text: segment.text };
      phrases.push(continuing);
    }
  }
  const biography = phrases.flatMap(({ id, text }) => {
    const link = links.get(id);
    if (!link) return [];
    const beforeProject = projectFor(biographyHref(link, index, origin), index);
    const afterProject = projectFor(biographyHref(link, after, origin), after);
    if (beforeProject?.slug !== slug && afterProject?.slug !== slug) return [];
    return [{
      phrase: text,
      automatic: biographyDestination(link, origin).kind === "automatic",
      before: beforeProject ?? null,
      after: afterProject ?? null,
    }];
  });

  const categoryName = index.categories.find(group => group.id === categoryId)?.name ?? "";
  const selectedAfter = (document.caseStudies ?? []).flatMap((slot, i) => {
    const project = slot.slug === slug ? { slug, title: "", label: slot.label || categoryName }
      : selected.find(item => item.slug === slot.slug);
    return project ? [{ ...project, slot: i + 1 }] : [];
  });
  const placements = selectedAfter.flatMap((project, i) => {
    const previous = selected.findIndex(item => item.slug === project.slug);
    if (project.slug !== slug && previous === i) return [];
    return [{
      ...project,
      before: previous < 0 ? null : previous === 0 ? "Lead" : `Supporting ${previous}`,
      after: i === 0 ? "Lead" : `Supporting ${i}`,
    }];
  });
  return { biography, placements };
}

export async function loadPublicationImpact(client: SupabaseClient, query: URLSearchParams, origin: string) {
  const slug = query.get("slug") ?? "";
  if (slug.length > 100 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) {
    throw new HttpError(400, "The project’s public address is invalid. Reopen its editor and try again.");
  }
  const categoryId = identifier(query.get("category"));
  const { publishedRevision, catalogueRevision, document: raw, index, selected: posts } = await loadReviewSnapshot(client);
  const category = index.categories.find(group => group.id === categoryId);
  if (!category) {
    throw new HttpError(409, "This project category changed. Open the editor again and check its category.");
  }
  const document = parseDocument(raw);
  const selected = caseStudiesFromPublications(document.caseStudies, index, posts)
    .map(({ slug, title, label }) => ({ slug, title, label }));
  return {
    ...projectPublicationImpact({ document, index, selected, slug, categoryId, origin }),
    categoryName: category.name, review: { publishedRevision, catalogueRevision },
  };
}
