import { HttpError } from "../cms/http.server";
import { devPublishedWorksEnabled, publishedWorksEnabled } from "./config.server";
import { DEFAULT_CATEGORIES, parseBlocks, type WorkBlock } from "./content";
import { databaseError, publicClient } from "./database.server";
import { deliveryUrl } from "./video.server";

export type WorkIndex = {
  categories: { id: string; name: string; posts: { slug: string; title: string }[] }[];
};
export type PublishedPost = { slug: string; title: string; categoryId: string; categoryName: string; blocks: WorkBlock[] };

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
