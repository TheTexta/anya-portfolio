import { HttpError } from "../cms/http.server";
import { caseStudyLabels, type CaseStudySlot, type PortfolioLink } from "../cms/content";
import { defaultDocument } from "../cms/default-content";
import { cmsEnabled } from "../cms/config.server";
import { devPublishedWorksEnabled, publishedWorksEnabled, publishingEnabled } from "./config.server";
import { DEFAULT_CATEGORIES, parseBlocks, type WorkBlock } from "./content";
import { databaseError, publicClient, rpc } from "./database.server";
import { deliveryUrl } from "./video.server";

export type WorkIndex = {
  categories: { id: string; name: string; posts: { slug: string; title: string }[] }[];
};
export type PublishedPost = { slug: string; title: string; categoryId: string; categoryName: string; blocks: WorkBlock[] };

export async function hasPublishedResume(): Promise<boolean> {
  if (!publishingEnabled()) return false;
  return await rpc<boolean>(publicClient(), "anya_work_has_resume") === true;
}

// Only the original three destinations follow their category. An editor's
// explicit choice stays on that project even as newer work is published.
export function biographyHref(link: PortfolioLink, index: WorkIndex | null, origin: string) {
  const [film, social, tvm] = DEFAULT_CATEGORIES;
  const categories = new Map([["tvm", tvm.id], ["post-credits", film.id], ["mws", social.id]]);
  if (defaultDocument.links.some(original => original.id === link.id && original.href === link.href)) {
    const post = index?.categories.find(group => group.id === categories.get(link.id))?.posts[0];
    return post ? `/work/${post.slug}` : undefined;
  }
  const url = new URL(link.href);
  const match = url.pathname.match(/^\/work\/([^/]+)\/?$/);
  if (url.origin !== origin || !match) return link.href;
  const published = index?.categories.some(group => group.posts.some(post => post.slug === match[1]));
  return published ? `${url.pathname}${url.search}${url.hash}` : undefined;
}

export function caseStudyPreview(blocks: WorkBlock[]) {
  // The fitting boundary depends on the rendered title, column and font metrics.
  const excerpt = blocks.flatMap(block => block.type === "paragraph" ? [block.text] : [])
    .join(" ").replace(/\s+/gu, " ").trim();
  for (const block of blocks) {
    if (block.type === "image" && block.url) return { excerpt, media: { src: block.url, alt: block.alt } };
    if (block.type === "video" && block.posterUrl) {
      return { excerpt, media: { src: block.posterUrl, alt: "", stream: block.playbackUrl, videoId: block.videoId } };
    }
  }
  return { excerpt, media: null };
}

export async function loadCaseStudies(slots: CaseStudySlot[] | undefined, index: WorkIndex | null) {
  if (!publishedWorksEnabled()) return [];
  // Read-only local Works mode uses the bundled biography, without editor settings.
  if (!cmsEnabled() && devPublishedWorksEnabled() && index) {
    const [film, social, tvm] = DEFAULT_CATEGORIES;
    slots = [tvm, film, social].map(({ id }, i) => ({
      label: caseStudyLabels[i]!, slug: index.categories.find(category => category.id === id)?.posts[0]?.slug ?? null,
    }));
  }
  if (!slots) return [];
  const slugs = slots.flatMap(slot => slot.slug ? [slot.slug] : []);
  if (!slugs.length) return [];
  const { data, error } = await publicClient().from("anya_work_published_posts")
    .select("slug, title, blocks").in("slug", slugs);
  databaseError(error);
  return slots.flatMap(({ label, slug }, i) => {
    const post = data?.find(row => row.slug === slug);
    if (!slug || !post) return [];
    try {
      return [{ id: `study-${i + 1}`, label, slug, title: String(post.title), ...caseStudyPreview(publicBlocks(post.blocks)) }];
    } catch {
      // A malformed publication must not break the other previews or the biography.
      return [];
    }
  });
}

export function publicBlocks(value: unknown): WorkBlock[] {
  const blocks = parseBlocks(value);
  // The public endpoint checks committed publication before serving private R2
  // bytes. Local read-only development neither proxies nor reads that storage.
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
    client.from("anya_work_published_posts").select("slug, title, category_id").order("published_at", { ascending: false }),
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
  const { data, error } = await client.from("anya_work_published_posts")
    .select("slug, title, category_id, blocks").eq("slug", slug).maybeSingle();
  databaseError(error);
  if (!data) return null;
  const category = await client.from("anya_work_categories").select("name").eq("id", data.category_id).single();
  databaseError(category.error);
  return {
    slug: data.slug, title: data.title, categoryId: data.category_id,
    categoryName: category.data!.name, blocks: publicBlocks(data.blocks),
  };
}
