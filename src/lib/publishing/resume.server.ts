import { serviceClient } from "../cms/backend.server";
import { HttpError } from "../cms/http.server";
import { publishingEnabled } from "./config.server";
import { databaseError, publicClient } from "./database.server";

type ResumeDownload =
  | { kind: "download"; response: Response }
  | { kind: "unpublished" }
  | { kind: "unavailable"; error: unknown };

async function publishedResume(client: ReturnType<typeof serviceClient>) {
  const { data, error } = await client.from("anya_work_resume").select("asset_id").eq("id", true).maybeSingle();
  databaseError(error);
  return data;
}

export async function hasAvailableResume(revision?: number): Promise<boolean> {
  if (!publishingEnabled()) return false;
  const signal = AbortSignal.timeout(2000);
  const client = publicClient();
  const publication = async () => {
    const {data,error} = await client.rpc("anya_live_resume").abortSignal(signal);
    databaseError(error);
    return data;
  };
  const current = await publication();
  if (!current || typeof current.id !== "string" || (revision !== undefined && current.revision !== revision)) return false;
  const { hasStoredResume } = await import("./storage.server");
  if (!await hasStoredResume(current.id, current.size, signal)) return false;
  const confirmed = await publication();
  return confirmed?.id === current.id && confirmed.revision === current.revision;
}

export async function loadResumeDownload(): Promise<ResumeDownload> {
  if (!publishingEnabled()) return { kind: "unpublished" };

  try {
    const client = serviceClient();
    const publication = await publishedResume(client);
    if (!publication) return { kind: "unpublished" };

    const { assetResponse, readAsset } = await import("./storage.server");
    const file = await readAsset(client, publication.asset_id, "pdf").catch((error: unknown) => ({ error }));
    // Withdrawal takes precedence even if removal interrupted the file read.
    const current = await publishedResume(client);
    if (!current) return { kind: "unpublished" };
    if (current.asset_id !== publication.asset_id) throw new HttpError(503, "File temporarily unavailable.");
    if ("error" in file) return { kind: "unavailable", error: file.error };
    return { kind: "download", response: assetResponse(file.bytes, "pdf") };
  } catch (error) {
    return { kind: "unavailable", error };
  }
}
