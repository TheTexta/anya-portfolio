import type { APIRoute } from "astro";
import { serviceClient } from "../../../lib/cms/backend.server";
import { HttpError, json } from "../../../lib/cms/http.server";
import { publishingEnabled } from "../../../lib/publishing/config.server";
import { identifier } from "../../../lib/publishing/content";
import { databaseError, publicClient } from "../../../lib/publishing/database.server";
import { assetResponse, readAsset } from "../../../lib/publishing/storage.server";

export const GET: APIRoute = async ({ params }) => {
  try {
    if (!publishingEnabled()) throw new HttpError(404, "File not found.");
    const [resource, id, extra] = (params.action || "").split("/");
    if (extra) throw new HttpError(404, "File not found.");
    if (resource === "images" && id) {
      identifier(id);
      // Public visibility comes from committed snapshots, never asset existence.
      const { data, error } = await publicClient().from("anya_work_published_posts").select("slug")
        .contains("blocks", JSON.stringify([{ type: "image", assetId: id }])).limit(1);
      databaseError(error);
      if (!data?.length) throw new HttpError(404, "File not found.");
      const { bytes } = await readAsset(serviceClient(), id, "image");
      return assetResponse(bytes, "image");
    }
    if (resource === "resume" && !id) {
      const client = serviceClient();
      const { data, error } = await client.from("anya_work_resume").select("asset_id").eq("id", true).maybeSingle();
      databaseError(error);
      if (!data) throw new HttpError(404, "Resume not found.");
      const { bytes } = await readAsset(client, data.asset_id, "pdf");
      return assetResponse(bytes, "pdf");
    }
    throw new HttpError(404, "File not found.");
  } catch (error) {
    return error instanceof HttpError ? json({ error: error.message }, error.status) : json({ error: "File temporarily unavailable." }, 503);
  }
};
