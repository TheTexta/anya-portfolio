import type { SupabaseClient } from "@supabase/supabase-js";
import { HttpError } from "../cms/http.server";
import { identifier, parseBlocks, revision, text } from "./content";
import { databaseError, rpc } from "./database.server";
import { savePost } from "./operations.server";

type HistoryPage = {
  versions: { revision: number; title: string; savedAt: string }[];
  nextBefore: number | null;
};

/** Authenticated editor route only. No media bytes, signed URLs or publication writes. */
export async function readHistoryVersion(client: SupabaseClient, id: string, source: string) {
  if (!/^(0|[1-9][0-9]{0,9})$/.test(source)) throw new HttpError(400, "Invalid history revision.");
  const sourceRevision = revision(Number(source));
  const { data, error } = await client.from("anya_work_post_history")
    .select("title, category_id, blocks").eq("post_id", identifier(id)).eq("revision", sourceRevision).maybeSingle();
  databaseError(error);
  if (!data) throw new HttpError(404, "Saved version not found.");
  return {
    revision: sourceRevision, title: text(data.title, "Title", 200),
    categoryId: identifier(data.category_id), blocks: parseBlocks(data.blocks),
  };
}

/** Caller must check Anya editor membership before supplying the service client. */
export async function listHistory(client: SupabaseClient, id: string, before?: string | null): Promise<HistoryPage> {
  let cursor: number | null = null;
  if (before !== undefined && before !== null) {
    if (typeof before !== "string" || !/^(0|[1-9][0-9]{0,9})$/.test(before)) {
      throw new HttpError(400, "Invalid history cursor.");
    }
    cursor = revision(Number(before));
  }
  return rpc<HistoryPage>(client, "anya_work_list_history", { p_id: identifier(id), p_before: cursor });
}

/** Restore is an ordinary CAS save, not a rewind or a publication operation. */
export async function restoreDraft(
  client: SupabaseClient, id: string, input: { revision: unknown; sourceRevision: unknown },
) {
  const postId = identifier(id);
  const currentRevision = revision(input.revision);
  const sourceRevision = revision(input.sourceRevision);
  const { data, error } = await client.from("anya_work_post_history")
    .select("title, category_id, blocks").eq("post_id", postId).eq("revision", sourceRevision).maybeSingle();
  databaseError(error);
  if (!data) throw new HttpError(404, "Saved version not found.");
  // Reuse exactly the current save path: validate text/blocks, strip media URLs,
  // require live asset/category IDs, reject stale tabs and in-flight publication.
  return savePost(client, postId, {
    revision: currentRevision, title: data.title, categoryId: data.category_id, blocks: data.blocks,
  });
}
