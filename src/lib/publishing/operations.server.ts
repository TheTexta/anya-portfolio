import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { HttpError } from "../cms/http.server";
import { identifier, parseBlocks, parseProjectDetails, revision, slugBase, text, type WorkBlock } from "./content";
import { databaseError, rpc } from "./database.server";
import { parseReviewRevisions } from "./impact.server";
import { parsePublicFilm, parseVideoState, videoRequest } from "./video.server";

type PostRow = {
  id: string; title: string; slug: string; category_id: string; revision: number;
  blocks: WorkBlock[]; published_revision: number | null; project_details?: unknown;
};
type Operation = { id: string; post_id: string; blocks: WorkBlock[]; action: "publish" | "unpublish" };

export class PendingFilmCleanup extends HttpError {
  constructor(readonly failure: HttpError) {
    super(failure.status, `${failure.message} Film cleanup is pending. Check Projects again shortly.`);
  }
}

export function adminPost(post: PostRow) {
  return {
    id: post.id, title: post.title, slug: post.slug, categoryId: post.category_id, revision: post.revision,
    projectDetails: parseProjectDetails(post.project_details),
    blocks: parseBlocks(post.blocks, { stored: true }).map((block) => block.type === "image"
      ? { ...block, url: `/api/admin/publishing/images/${block.assetId}` } : block),
    status: post.published_revision === null ? "draft" : "published",
    hasUnpublishedChanges: post.published_revision !== post.revision,
  };
}

export async function getPost(client: SupabaseClient, id: string) {
  identifier(id);
  const { data, error } = await client.from("anya_work_posts").select("*").eq("id", id).maybeSingle();
  databaseError(error);
  if (!data) throw new HttpError(404, "Project not found.");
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

export async function deletePost(client: SupabaseClient, id: string, input: Record<string, unknown>) {
  if (input.confirm !== "delete-permanently") throw new HttpError(400, "Confirm permanent deletion first.");
  const { data, error } = await client.rpc("anya_work_delete_post", {
    p_id: identifier(id), p_revision: revision(input.revision), p_slug: text(input.slug, "Project address", 100),
  });
  if (error?.code === "PT409") throw new HttpError(409, "Unpublish this project before deleting it.");
  if (error?.code === "40001") throw new HttpError(409, "This project changed. Reload the list and review it before deleting.");
  databaseError(error);
  if (data !== id) throw new HttpError(503, "Deletion not confirmed. Reload Projects to check.");
  return { deletedId: id };
}

export async function savePost(client: SupabaseClient, id: string, input: Record<string, unknown>) {
  const saved = await rpc<PostRow>(client, "anya_work_save_post", {
    p_id: identifier(id), p_revision: revision(input.revision), p_title: text(input.title, "Title", 200).trim(),
    p_category_id: identifier(input.categoryId), p_blocks: parseBlocks(input.blocks),
    ...(input.projectDetails === undefined ? {} : { p_project_details: parseProjectDetails(input.projectDetails) }),
  });
  return adminPost(saved);
}

export type VideoRetirementResult = {
  attempted: number; retired: number; failed: number; mediaCleanupPending: boolean;
};

/** One durable batch, shared by editor recovery and the isolated scheduler.
 * Claims/backoff survive crashes and prevent failing refs starving later rows.
 * Only an exact immutable, desired=false reference can be removed or acknowledged.
 */
export async function reconcileVideoRetirements(client: SupabaseClient, signal?: AbortSignal): Promise<VideoRetirementResult> {
  const claim = randomUUID();
  const refs = await rpc<{ operation_id: string; video_id: string; reference: string }[]>(
    client, "anya_work_claim_video_retirements", { p_claim: claim },
  );
  let retired = 0;
  await Promise.all(refs.map(async (ref) => {
    let synced = false;
    try {
      const released = await videoRequest(`/videos/${encodeURIComponent(ref.video_id)}/unpublish`, "POST", { reference: ref.reference }, undefined, signal);
      // Other generations/sites may still use this film. Match this release,
      // not its global playback status or remaining reference count.
      synced = released.id === ref.video_id && released.reference === ref.reference;
    } catch {
      // No upstream text/IDs/URLs are logged or stored. Ambiguous responses,
      // including 404, remain pending; never remove every reference for a video.
    }
    try {
      const acknowledged = await rpc<boolean>(client, "anya_work_finish_video_retirement", {
        p_operation: ref.operation_id, p_video: ref.video_id, p_claim: claim, p_synced: synced,
      });
      if (synced && acknowledged) retired += 1;
    } catch {
      // Lost acknowledgements retry idempotently after the durable retry time.
    }
  }));
  const failed = refs.length - retired;
  const pending = await rpc<boolean>(client, "anya_work_video_retirement_pending");
  return { attempted: refs.length, retired, failed, mediaCleanupPending: failed > 0 || pending };
}

export async function reconcileVideoReferences(client: SupabaseClient): Promise<boolean> {
  return (await reconcileVideoRetirements(client)).mediaCleanupPending;
}

type ReviewArgs = { p_published_revision: number; p_catalogue_revision: string };

async function publicationRpc<T>(client: SupabaseClient, name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await client.rpc(name, args);
  if (error?.code === "PT412") throw new HttpError(412, "The homepage impact changed. Open a new review before publishing.");
  databaseError(error);
  return data;
}

async function touch(client: SupabaseClient, operation: string, review: ReviewArgs) {
  if (!await publicationRpc<boolean>(client, "anya_work_touch_reviewed_publication", { p_id: operation, ...review })) {
    throw new HttpError(409, "This publishing attempt expired. Reload and try again.");
  }
}

export async function publishPost(client: SupabaseClient, id: string, input: Record<string, unknown>, action: "publish" | "unpublish") {
  const review = action === "publish" ? parseReviewRevisions(input.review) : undefined;
  const reviewArgs = review && { p_published_revision: review.publishedRevision, p_catalogue_revision: review.catalogueRevision };
  const preparation = { p_id: identifier(id), p_revision: revision(input.revision), p_operation: randomUUID() };
  const operation = reviewArgs
    ? await publicationRpc<Operation>(client, "anya_work_begin_reviewed_publication", { ...preparation, ...reviewArgs })
    : await rpc<Operation>(client, "anya_work_begin_publication", { ...preparation, p_action: action });
  try {
    const blocks = parseBlocks(operation.blocks);
    const videoViews = new Map<string, ReturnType<typeof parsePublicFilm>>();
    if (reviewArgs) {
      for (const block of blocks) {
        if (block.type !== "video" || videoViews.has(block.videoId)) continue;
        await touch(client, operation.id, reviewArgs);
        const before = parseVideoState(await videoRequest(`/videos/${encodeURIComponent(block.videoId)}`));
        if (before.id !== block.videoId || !["ready", "published"].includes(before.status)) {
          throw new HttpError(409, "Wait until every original video has finished processing before publishing.");
        }
        await touch(client, operation.id, reviewArgs);
        const reference = `anya-work:${operation.post_id}:${operation.id}`;
        const grant = await videoRequest(`/videos/${encodeURIComponent(block.videoId)}/publish`, "POST", { reference });
        // A different post or the outgoing revision can already make this film
        // public. Its global status alone cannot acknowledge the new reference.
        if (grant.id !== block.videoId || grant.reference !== reference) {
          throw new HttpError(502, "The film reference could not be confirmed. This change was not published.");
        }
        const grantedFilm = parsePublicFilm(grant, block.videoId);
        const published = await videoRequest(`/videos/${encodeURIComponent(block.videoId)}`);
        const film = parsePublicFilm(published, block.videoId);
        if (!Array.isArray(published.references) || !published.references.includes(reference) ||
            film.playbackUrl !== grantedFilm.playbackUrl || film.posterUrl !== grantedFilm.posterUrl) {
          throw new HttpError(502, "The video publication could not be verified. This change was not published.");
        }
        videoViews.set(block.videoId, film);
        const { data, error } = await client.from("anya_work_video_refs").update({ synced: true })
          .eq("operation_id", operation.id).eq("video_id", block.videoId).eq("desired", true).select("video_id");
        databaseError(error);
        if (data?.length !== 1) throw new HttpError(409, "This publishing attempt expired. Reload and try again.");
      }
    }
    const publishedBlocks = blocks.map((block): WorkBlock =>
      block.type === "video" && action === "publish" ? { ...block, ...videoViews.get(block.videoId)! } : block);
    const args = { p_id: operation.id, p_blocks: publishedBlocks };
    const saved = reviewArgs
      ? await publicationRpc<PostRow>(client, "anya_work_finish_reviewed_publication", { ...args, ...reviewArgs })
      : await rpc<PostRow>(client, "anya_work_finish_publication", args);
    // Snapshot is committed before old references are released. Cleanup failure
    // leaves a durable queue, not a partially replaced public post.
    let mediaCleanupPending = true;
    try { mediaCleanupPending = await reconcileVideoReferences(client); } catch { /* durable scheduler/editor retry */ }
    return { ...adminPost(saved), mediaCleanupPending };
  } catch (error) {
    // Commit may have succeeded despite a lost response. Aborting only affects
    // 'preparing' operations, never the operation backing a committed snapshot.
    let cleanupUnconfirmed = true;
    try {
      await rpc(client, "anya_work_abort_publication", { p_id: operation.id });
      // A lost commit response may leave the outgoing generation awaiting retirement.
      cleanupUnconfirmed = await reconcileVideoReferences(client);
    } catch { /* durable operation/lease lets a later request finish cleanup */ }
    if (cleanupUnconfirmed) {
      const failure = error instanceof HttpError ? error : new HttpError(503, "The publication could not be confirmed.");
      throw new PendingFilmCleanup(failure);
    }
    throw error;
  }
}
