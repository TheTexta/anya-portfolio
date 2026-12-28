import { randomUUID } from "node:crypto";
import type { APIRoute } from "astro";
import { requireEditor, serviceClient } from "../../../../lib/cms/backend.server";
import { env } from "../../../../lib/cms/config.server";
import { HttpError, assertSameOrigin, json } from "../../../../lib/cms/http.server";
import { requirePublishing } from "../../../../lib/publishing/config.server";
import { identifier, revision, text } from "../../../../lib/publishing/content";
import { databaseError, rpc } from "../../../../lib/publishing/database.server";
import { listHistory, readHistoryVersion, restoreDraft } from "../../../../lib/publishing/history.server";
import { listMedia } from "../../../../lib/publishing/library.server";
import { loadPublicationImpact } from "../../../../lib/publishing/impact.server";
import { deleteUpload, inspectUploads, uploadDetails } from "../../../../lib/publishing/uploads.server";
import { createPost, deletePost, getPost, PendingFilmCleanup, publishPost, reconcileVideoReferences, savePost } from "../../../../lib/publishing/operations.server";
import { readPublishingJson as readJson } from "../../../../lib/publishing/http.server";
import { assetResponse, readAsset, readUpload, uploadAsset } from "../../../../lib/publishing/storage.server";
import { createVideo, deliveryUrl, loadVideoPolicy, parseVideoPreview, parseVideoState, requireVideo, videoRequest } from "../../../../lib/publishing/video.server";

function fail(error: unknown): Response {
  if (error instanceof PendingFilmCleanup) return json({ error: error.failure.message, mediaCleanupPending: true }, error.status);
  if (error instanceof HttpError) return json({ error: error.message }, error.status);
  // Never echo upstream errors, credentials, content, or signed URLs to logs.
  return json({ error: "Project publishing is temporarily unavailable. Reload to check the saved state, then try again." }, 503);
}

export const ALL: APIRoute = async ({ request, cookies, params }) => {
  try {
    requirePublishing();
    const method = request.method;
    if (!["GET", "POST", "PUT"].includes(method)) throw new HttpError(405, "Method not allowed.");
    if (method !== "GET") assertSameOrigin(request, env("SITE_URL"));
    const { user } = await requireEditor(cookies, request);
    const client = serviceClient();
    const parts = (params.action || "").split("/");
    const [resource, id, action] = parts;
    if (parts.length > 3) throw new HttpError(404, "Route not found.");

    if (resource === "categories" && !id) {
      if (method === "PUT") {
        const input = await readJson(request);
        if (!Array.isArray(input.categories) || input.categories.length < 1 || input.categories.length > 30) {
          throw new HttpError(400, "Use between 1 and 30 categories.");
        }
        const categories = input.categories.map((category) => {
          if (!category || typeof category !== "object" || Array.isArray(category)) throw new HttpError(400, "Invalid category.");
          return {
            id: category.id === undefined ? randomUUID() : identifier(category.id),
            name: text(category.name, "Category name", 100).trim(),
          };
        });
        const replacements: Record<string, string> = {};
        if (input.replacements !== undefined) {
          if (!input.replacements || typeof input.replacements !== "object" || Array.isArray(input.replacements) ||
              Object.keys(input.replacements).length > 30) throw new HttpError(400, "Invalid category replacements.");
          for (const [oldId, keptId] of Object.entries(input.replacements)) replacements[identifier(oldId)] = identifier(keptId);
        }
        const { error } = await client.rpc("anya_work_set_categories", {
          p_categories: categories, p_revision: revision(input.revision), p_replacements: replacements,
        });
        if (error?.code === "23503") throw new HttpError(400, "Choose a replacement for the removed category. It still has draft or published projects.");
        if (error?.code === "23505") throw new HttpError(400, "Give each category a different name.");
        if (error?.code === "22023" || error?.code === "23514") throw new HttpError(400, "Check the category names and selected replacements.");
        if (error?.code === "55P03") throw new HttpError(423, "A project using this category is being published. Wait a moment, then save again.");
        databaseError(error);
      } else if (method !== "GET") throw new HttpError(405, "Method not allowed.");
      // One SQL snapshot binds the category list to its revision, so a concurrent
      // save cannot return an old list paired with a newer revision.
      return json(await rpc(client, "anya_work_get_categories"));
    }
    if (resource === "media" && parts.length === 1 && method === "GET") {
      return json(await listMedia(client, new URL(request.url).searchParams));
    }
    if (resource === "publication-impact" && parts.length === 1 && method === "GET") {
      const url = new URL(request.url);
      return json(await loadPublicationImpact(client, url.searchParams, url.origin));
    }
    if (resource === "uploads") {
      const query = new URL(request.url).searchParams;
      if (method === "GET" && !action) return json(id ? await uploadDetails(client, id, query) : await inspectUploads(client, query));
      if (method === "GET" && id && action === "pdf") return assetResponse((await readAsset(client, id, "pdf")).bytes, "pdf");
      if (method === "POST" && id && action === "delete") return json(await deleteUpload(client, id, await readJson(request)));
    }
    if (resource === "posts") {
      if (id && action === "delete" && method === "POST") {
        return json(await deletePost(client, id, await readJson(request)));
      }
      if (id && action === "history" && method === "GET") {
        const params = new URL(request.url).searchParams;
        const source = params.get("revision");
        return json(source === null ? await listHistory(client, id, params.get("before"))
          : await readHistoryVersion(client, id, source));
      }
      if (id && action === "restore" && method === "POST") {
        const { revision, sourceRevision } = await readJson(request);
        await rpc(client, "anya_work_expire_publications");
        return json(await restoreDraft(client, id, { revision, sourceRevision }));
      }
      if (!id && method === "GET") {
        const mediaCleanupPending = await reconcileVideoReferences(client);
        const { data, error } = await client.from("anya_work_posts")
          .select("id, title, slug, category_id, revision, published_revision").order("updated_at", { ascending: false });
        databaseError(error);
        return json({ posts: (data || []).map((post) => ({
          id: post.id, title: post.title, slug: post.slug, categoryId: post.category_id, revision: post.revision,
          status: post.published_revision === null ? "draft" : "published",
          hasUnpublishedChanges: post.published_revision !== post.revision,
        })), mediaCleanupPending });
      }
      if (!id && method === "POST") return json(await createPost(client, user.id, await readJson(request)), 201);
      if (id && !action && method === "GET") return json(await getPost(client, id));
      if (id && !action && method === "PUT") {
        await rpc(client, "anya_work_expire_publications");
        return json(await savePost(client, id, await readJson(request)));
      }
      if (id && (action === "publish" || action === "unpublish") && method === "POST") {
        await rpc(client, "anya_work_expire_publications");
        return json(await publishPost(client, id, await readJson(request), action));
      }
    }
    if (resource === "images") {
      if (!id && method === "POST") return json(await uploadAsset(client, user.id, await readUpload(request), "image"), 201);
      if (id && !action && method === "GET") {
        const { bytes } = await readAsset(client, identifier(id), "image");
        return assetResponse(bytes, "image");
      }
    }
    if (resource === "resume" && !id) {
      if (method === "GET") return json({ hasResume: await rpc<boolean>(client, "anya_work_has_resume") });
      if (method === "POST") {
        throw new HttpError(409, "Reload Homepage to review the latest Contact and résumé before publishing.");
      }
    }
    if (resource === "video-policy" && !id && method === "GET") return json(await loadVideoPolicy());
    if (resource === "videos") {
      if (!id && method === "POST") return json(await createVideo(
        client, user.id, await readJson(request), request.headers.get("idempotency-key") ?? undefined,
      ), 201);
      if (id) {
        await requireVideo(client, id);
        const path = `/videos/${encodeURIComponent(id)}`;
        if (!action && method === "GET") {
          const state = parseVideoState(await videoRequest(path));
          if (state.id !== id) throw new HttpError(502, "The video service returned a different upload.");
          return json(state);
        }
        if (action === "preview" && method === "GET") {
          const preview = await videoRequest(`${path}/preview`);
          return json(parseVideoPreview(preview, id));
        }
        if (action === "parts" && method === "POST") {
          const { partNumber } = await readJson(request);
          if (!Number.isInteger(partNumber) || (partNumber as number) < 1 || (partNumber as number) > 10_000) {
            throw new HttpError(400, "Invalid upload part number.");
          }
          const part = await videoRequest(`${path}/parts`, "POST", { partNumber });
          return json({ url: deliveryUrl(part.url) });
        }
        if (["complete", "retry", "abort"].includes(action || "") && method === "POST") {
          await readJson(request);
          // The worker lists uploaded parts itself. Never forward a potentially
          // multi-megabyte client part list across its small JSON request limit.
          const completed = await videoRequest(`${path}/${action}`, "POST", {});
          if (action === "abort") return json({ ok: true });
          // Some workers acknowledge completion with no body; re-read the state.
          const state = parseVideoState(completed.id ? completed : await videoRequest(path));
          if (state.id !== id) throw new HttpError(502, "The video service returned a different upload.");
          return json(state);
        }
      }
    }
    if (resource === "reconcile" && !id && method === "POST") return json({ mediaCleanupPending: await reconcileVideoReferences(client) });
    throw new HttpError(404, "Route not found.");
  } catch (error) { return fail(error); }
};
