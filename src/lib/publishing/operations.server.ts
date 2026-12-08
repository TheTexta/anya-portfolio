import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { HttpError } from "../cms/http.server";
import { identifier, parseBlocks, revision, slugBase, text, type WorkBlock } from "./content";
import { databaseError, rpc } from "./database.server";
import { parseVideoState, videoRequest } from "./video.server";

type PostRow = {
  id: string; title: string; slug: string; category_id: string; revision: number;
  blocks: WorkBlock[]; published_revision: number | null;
};
type Operation = { id: string; post_id: string; blocks: WorkBlock[]; action: "publish" | "unpublish" };

export function adminPost(post: PostRow) {
  return {
    id: post.id, title: post.title, slug: post.slug, categoryId: post.category_id, revision: post.revision,
    blocks: parseBlocks(post.blocks).map((block) => block.type === "image"
      ? { ...block, url: `/api/admin/publishing/images/${block.assetId}` } : block),
    status: post.published_revision === null ? "draft" : "published",
    hasUnpublishedChanges: post.published_revision !== post.revision,
  };
}

export async function getPost(client: SupabaseClient, id: string) {
  identifier(id);
  const { data, error } = await client.from("anya_work_posts").select("*").eq("id", id).maybeSingle();
  databaseError(error);
  if (!data) throw new HttpError(404, "Post not found.");
  return adminPost(data);
}

export async function createPost(client: SupabaseClient, userId: string, input: Record<string, unknown>) {
  const id = randomUUID();
  const title = text(input.title, "Title", 200).trim();
  await rpc(client, "anya_work_create_post", {
    p_id: id, p_slug: `${slugBase(title)}-${id.slice(0, 8)}`, p_title: title,
    p_category_id: identifier(input.categoryId), p_user: userId,
  });
  return { id };
}

export async function savePost(client: SupabaseClient, id: string, input: Record<string, unknown>) {
  const saved = await rpc<PostRow>(client, "anya_work_save_post", {
    p_id: identifier(id), p_revision: revision(input.revision), p_title: text(input.title, "Title", 200).trim(),
    p_category_id: identifier(input.categoryId), p_blocks: parseBlocks(input.blocks),
  });
  return adminPost(saved);
}

/** Durable retry queue: removal is idempotent and scoped to one immutable generation.
 * Failed cleanup never removes a newer generation's reference. Reconcile on admin
 * visits/mutations or POST /reconcile; no external scheduler/deployment is assumed.
 */
export async function reconcileVideoReferences(client: SupabaseClient): Promise<boolean> {
  await rpc(client, "anya_work_expire_publications");
  const { data, error } = await client.from("anya_work_video_refs")
    .select("operation_id, video_id, reference").eq("desired", false).eq("synced", false).limit(6);
  databaseError(error);
  let pending = false;
  await Promise.all((data || []).map(async (ref) => {
    try {
      await videoRequest(`/videos/${encodeURIComponent(ref.video_id)}/unpublish`, "POST", { reference: ref.reference });
      const result = await client.from("anya_work_video_refs").update({ synced: true })
        .eq("operation_id", ref.operation_id).eq("video_id", ref.video_id).eq("desired", false);
      if (result.error) pending = true;
    } catch {
      // An ambiguous remote response is not acknowledged. Retry the exact same
      // reference next time; never compensate by removing all refs for a video.
      pending = true;
    }
  }));
  return pending || (data?.length || 0) >= 6;
}

async function touch(client: SupabaseClient, operation: string) {
  if (!await rpc<boolean>(client, "anya_work_touch_publication", { p_id: operation })) {
    throw new HttpError(409, "This publishing attempt expired. Reload and try again.");
  }
}

export async function publishPost(client: SupabaseClient, id: string, input: Record<string, unknown>, action: "publish" | "unpublish") {
  const operation = await rpc<Operation>(client, "anya_work_begin_publication", {
    p_id: identifier(id), p_revision: revision(input.revision), p_action: action, p_operation: randomUUID(),
  });
  try {
    const blocks = parseBlocks(operation.blocks);
    const videoViews = new Map<string, { playbackUrl: string; posterUrl?: string }>();
    if (action === "publish") {
      for (const block of blocks) {
        if (block.type !== "video" || videoViews.has(block.videoId)) continue;
        await touch(client, operation.id);
        const before = parseVideoState(await videoRequest(`/videos/${encodeURIComponent(block.videoId)}`));
        if (before.id !== block.videoId || !["ready", "published"].includes(before.status)) {
          throw new HttpError(409, "Wait until every original video has finished processing before publishing.");
        }
        await touch(client, operation.id);
        await videoRequest(`/videos/${encodeURIComponent(block.videoId)}/publish`, "POST", {
          reference: `anya-work:${operation.post_id}:${operation.id}`,
        });
        const published = parseVideoState(await videoRequest(`/videos/${encodeURIComponent(block.videoId)}`));
        if (published.id !== block.videoId || published.status !== "published" || !published.playbackUrl) {
          throw new HttpError(502, "The video publication could not be verified. Your previous post is still available.");
        }
        videoViews.set(block.videoId, {
          playbackUrl: published.playbackUrl, ...(published.posterUrl ? { posterUrl: published.posterUrl } : {}),
        });
        const { data, error } = await client.from("anya_work_video_refs").update({ synced: true })
          .eq("operation_id", operation.id).eq("video_id", block.videoId).eq("desired", true).select("video_id");
        databaseError(error);
        if (data?.length !== 1) throw new HttpError(409, "This publishing attempt expired. Reload and try again.");
      }
    }
    const publishedBlocks = blocks.map((block): WorkBlock =>
      block.type === "video" && action === "publish" ? { ...block, ...videoViews.get(block.videoId)! } : block);
    const saved = await rpc<PostRow>(client, "anya_work_finish_publication", { p_id: operation.id, p_blocks: publishedBlocks });
    // Snapshot is committed before old references are released. Cleanup failure
    // leaves a durable queue, not a partially replaced public post.
    let mediaCleanupPending = true;
    try { mediaCleanupPending = await reconcileVideoReferences(client); } catch { /* retry on the next visit */ }
    return { ...adminPost(saved), mediaCleanupPending };
  } catch (error) {
    // Commit may have succeeded despite a lost response. Aborting only affects
    // 'preparing' operations, never the operation backing a committed snapshot.
    try {
      await rpc(client, "anya_work_abort_publication", { p_id: operation.id });
      await reconcileVideoReferences(client);
    } catch { /* durable operation/lease lets a later request finish cleanup */ }
    throw error;
  }
}
