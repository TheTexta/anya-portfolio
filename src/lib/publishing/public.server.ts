import type { SupabaseClient } from "@supabase/supabase-js";
import { HttpError } from "../cms/http.server";
import { caseStudyLabels, type CaseStudySlot } from "../cms/content";
import type { WorkIndex } from "../cms/biography-links";
import { cmsEnabled } from "../cms/config.server";
import { devPublishedWorksEnabled, publishedWorksEnabled, publishingEnabled } from "./config.server";
import { DEFAULT_CATEGORIES, parseBlocks, parseProjectDetails, type ImageDimensions, type WorkBlock } from "./content";
import type { ProjectDetails } from "./project-details";
import { databaseError, publicClient, rpc } from "./database.server";
import { deliveryUrl } from "./video.server";

export { biographyHref, type WorkIndex } from "../cms/biography-links";
export type PublishedPost = { slug: string; title: string; categoryId: string; categoryName: string; blocks: WorkBlock[]; projectDetails: ProjectDetails };

export async function hasPublishedResume(): Promise<boolean> {
  if (!publishingEnabled()) return false;
  return await rpc<boolean>(publicClient(), "anya_work_has_resume") === true;
}

type PreviewImage = { src: string; alt: string; dimensions?: ImageDimensions };
type PreviewMedia = PreviewImage & { stream?: string; videoId?: string; fallbackImage?: PreviewImage };
export type FeaturedPublication = {
  slug: string; title: string; category_id: string; blocks: unknown; project_details?: unknown;
};
const sentences = new Intl.Segmenter("en", { granularity: "sentence" });

export function caseStudyPreview(blocks: WorkBlock[]) {
  const excerpt = blocks.flatMap(block => block.type === "paragraph" ? [block.text] : [])
    .join(" ").replace(/\s+/gu, " ").trim();
  let media: PreviewMedia | null = null;
  let alternatePoster: PreviewImage | undefined;
  for (const block of blocks) {
    if (block.type === "image" && block.url) {
      const image = { src: block.url, alt: block.alt, ...(block.dimensions && { dimensions: block.dimensions }) };
      if (!media) media = image;
      else if (media.src !== block.url) {
        media.fallbackImage = image;
        break;
      }
    } else if (block.type === "video" && block.posterUrl) {
      if (!media) media = { src: block.posterUrl, alt: "", stream: block.playbackUrl, videoId: block.videoId };
      else if (media.src !== block.posterUrl) alternatePoster ??= {src: block.posterUrl, alt: ""};
    }
  }
  if (media && alternatePoster) media.fallbackImage ??= alternatePoster;
  return { excerpt, media };
}

async function readPublications(client: SupabaseClient, slugs: string | string[]): Promise<FeaturedPublication[]> {
  const table = client.from("anya_work_published_posts");
  const fields = "slug, title, category_id, blocks";
  const read = async (schema: "current" | "legacy") => {
    const posts = schema === "current" ? table.select(`${fields}, project_details`) : table.select(fields);
    if (typeof slugs !== "string") return posts.in("slug", slugs);
    const { data, error } = await posts.eq("slug", slugs).maybeSingle();
    return { data: data ? [data] : [], error };
  };
  let result = await read("current");
  if (result.error?.code === "42703" &&
      result.error.message === "column anya_work_published_posts.project_details does not exist") {
    result = await read("legacy");
  }
  databaseError(result.error);
  return result.data ?? [];
}

export async function loadCaseStudies(slots: CaseStudySlot[] | undefined, index: WorkIndex | null) {
  if (!publishedWorksEnabled()) return [];
  if (!cmsEnabled() && devPublishedWorksEnabled() && index) {
    const [film, social, tvm] = DEFAULT_CATEGORIES;
    slots = [tvm, film, social].map(({ id }, i) => ({
      label: caseStudyLabels[i]!, slug: index.categories.find(category => category.id === id)?.posts[0]?.slug ?? null,
    }));
  }
  if (!slots) return [];
  const slugs = slots.flatMap(slot => slot.slug ? [slot.slug] : []);
  if (!slugs.length) return [];
  const posts = await readPublications(publicClient(), slugs);
  return caseStudiesFromPublications(slots, index, posts);
}

export function caseStudiesFromPublications(slots: CaseStudySlot[] | undefined, index: WorkIndex | null, posts: FeaturedPublication[]) {
  if (!slots) return [];
  return slots.flatMap(({ label, slug }, i) => {
    const post = posts.find(row => row.slug === slug);
    if (!slug || !post) return [];
    try {
      const preview = caseStudyPreview(publicBlocks(post.blocks));
      const details = parseProjectDetails(post.project_details);
      return [{
        id: `study-${i + 1}`, slug, title: String(post.title),
        label: label || index?.categories.find(group => group.id === post.category_id)?.name || "",
        summary: details.homepageExcerpt ?? sentences.segment(preview.excerpt).containing(0)?.segment.trim(),
        ...preview,
      }];
    } catch {
      return [];
    }
  });
}

export function publicBlocks(value: unknown): WorkBlock[] {
  const blocks = parseBlocks(value, { stored: true });
  const imageOrigin = devPublishedWorksEnabled() ? "https://anya-portfolio-liard.vercel.app" : "";
  return blocks.map((block, index): WorkBlock => {
    if (block.type === "image") return { ...block, url: `${imageOrigin}/api/publishing/images/${block.assetId}` };
    if (block.type !== "video") return block;
    const source = (value as Record<string, unknown>[])[index]!;
    if (typeof source.playbackUrl !== "string") throw new HttpError(503, "The video publication is incomplete.");
    return {
      ...block, playbackUrl: deliveryUrl(source.playbackUrl),
      ...(source.posterUrl ? { posterUrl: deliveryUrl(source.posterUrl) } : {}),
    };
  });
}

export async function loadWorkIndex(): Promise<WorkIndex> {
  if (!publishedWorksEnabled()) {
    return { categories: DEFAULT_CATEGORIES.map((category) => ({ ...category, posts: [] })) };
  }
  const client = publicClient();
  const [categories, posts] = await Promise.all([
    client.from("anya_work_categories").select("id, name").order("position"),
    client.from("anya_work_published_posts").select("slug, title, category_id").order("published_at", { ascending: false }).order("slug"),
  ]);
  for (const result of [categories, posts]) databaseError(result.error);
  return {
    categories: (categories.data || []).map((category) => ({
      id: category.id, name: category.name,
      posts: (posts.data || []).filter((post) => post.category_id === category.id).map(({ slug, title }) => ({ slug, title })),
    })),
  };
}

export async function loadPublishedPost(slug: string): Promise<PublishedPost | null> {
  if (!publishedWorksEnabled() || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) || slug.length > 100) return null;
  const client = publicClient();
  const [data] = await readPublications(client, slug);
  if (!data) return null;
  const category = await client.from("anya_work_categories").select("name").eq("id", data.category_id).single();
  databaseError(category.error);
  return {
    slug: data.slug, title: data.title, categoryId: data.category_id,
    categoryName: category.data!.name, blocks: publicBlocks(data.blocks), projectDetails: parseProjectDetails(data.project_details),
  };
}
