import { createHash, randomUUID } from "node:crypto";
import { DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { SupabaseClient } from "@supabase/supabase-js";
import { env } from "../cms/config.server";
import { HttpError } from "../cms/http.server";
import { databaseError } from "./database.server";
import { identifier, type ImageDimensions } from "./content";

export const MAX_FILE_BYTES = 4 * 1024 * 1024;
type Asset = { id: string; kind: "image" | "pdf"; storage_key: string; sha256: string; size: number; content_type: string };

function storage(maxAttempts?: number) {
  const localEndpoint = localS3Endpoint();
  if (!["R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_STAGING_BUCKET", ...(localEndpoint ? [] : ["R2_ACCOUNT_ID"])].every((key) => env(key))) {
    throw new HttpError(503, "Private work uploads are not configured yet.");
  }
  if (env("R2_STAGING_BUCKET") === env("R2_PUBLISHED_BUCKET")) throw new HttpError(503, "Work uploads require private staging storage.");
  return {
    bucket: env("R2_STAGING_BUCKET")!,
    client: new S3Client({
      region: localEndpoint ? "us-east-1" : "auto",
      endpoint: localEndpoint || `https://${env("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`,
      forcePathStyle: Boolean(localEndpoint),
      ...(maxAttempts ? { maxAttempts } : {}),
      credentials: { accessKeyId: env("R2_ACCESS_KEY_ID")!, secretAccessKey: env("R2_SECRET_ACCESS_KEY")! },
      requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED",
    }),
  };
}

export function localS3Endpoint(): string | undefined {
  const value = env("ANYA_PUBLISHING_LOCAL_S3_ENDPOINT");
  if (!value) return undefined;
  if (import.meta.env?.PROD || !["development", "test"].includes(env("NODE_ENV") || "")) {
    throw new HttpError(503, "Local work storage is only available in development and tests.");
  }
  let url: URL;
  try { url = new URL(value); } catch { throw new HttpError(503, "Invalid local work storage endpoint."); }
  if (url.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(url.hostname) || !url.port ||
      url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
    throw new HttpError(503, "Local work storage must use an HTTP loopback endpoint with an explicit port.");
  }
  return url.origin;
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function readVerified(key: string, size: number, hash: string): Promise<Uint8Array> {
  const { client, bucket } = storage();
  const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
  if (size < 1 || size > MAX_FILE_BYTES || head.ContentLength !== size) throw new HttpError(503, "The stored file could not be verified.");
  const object = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (!object.Body) throw new HttpError(503, "The stored file could not be read.");
  const chunks: Uint8Array[] = [];
  let length = 0;
  for await (const chunk of object.Body as AsyncIterable<Uint8Array>) {
    length += chunk.length;
    if (length > size) throw new HttpError(503, "The stored file could not be verified.");
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  if (bytes.length !== size || sha256(bytes) !== hash) throw new HttpError(503, "The stored file could not be verified.");
  return bytes;
}

async function putVerified(key: string, bytes: Uint8Array, contentType: string) {
  const { client, bucket } = storage();
  const hash = sha256(bytes);
  await client.send(new PutObjectCommand({
    Bucket: bucket, Key: key, Body: bytes, ContentType: contentType,
    CacheControl: "private, no-store", Metadata: { sha256: hash },
  }));
  await readVerified(key, bytes.length, hash);
  return hash;
}

/** Bound the body before multipart parsing, including requests without Content-Length. */
export async function readUploadForm(request: Request): Promise<FormData> {
  const contentType = request.headers.get("content-type") || "";
  const limit = MAX_FILE_BYTES + 64 * 1024;
  if (!/^multipart\/form-data;/.test(contentType)) throw new HttpError(415, "Send the file as multipart form data.");
  if (Number(request.headers.get("content-length")) > limit) throw new HttpError(413, "Choose a file no larger than 4 MB.");
  const reader = request.body?.getReader();
  if (!reader) throw new HttpError(400, "The upload request is empty.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { await reader.cancel(); throw new HttpError(413, "Choose a file no larger than 4 MB."); }
    chunks.push(value);
  }
  try {
    return await new Response(Buffer.concat(chunks), { headers: { "Content-Type": contentType } }).formData();
  } catch {
    throw new HttpError(400, "The upload could not be read. Choose the file again.");
  }
}

export function uploadFile(form: FormData): File {
  const file = form.get("file");
  if (!(file instanceof File) || !file.size || file.size > MAX_FILE_BYTES || form.getAll("file").length !== 1) {
    throw new HttpError(400, "Choose one file no larger than 4 MB.");
  }
  return file;
}

export async function readUpload(request: Request): Promise<File> {
  return uploadFile(await readUploadForm(request));
}

export function validatePdf(bytes: Uint8Array): void {
  const header = Buffer.from(bytes.slice(0, 16)).toString("latin1");
  const tail = Buffer.from(bytes.slice(-2048)).toString("latin1");
  // Structural checks, not a claim to disinfect arbitrary PDFs. Never render this
  // user file inline: the response is attachment-only, nosniff, and sandboxed.
  if (!bytes.length || bytes.length > MAX_FILE_BYTES || !/^%PDF-(1\.[0-7]|2\.0)[\r\n]/.test(header) ||
      !/%%EOF[\s\0]*$/.test(tail) || /\/(?:JavaScript|JS|Launch|EmbeddedFile|RichMedia|OpenAction|AA)\b/.test(Buffer.from(bytes).toString("latin1"))) {
    throw new HttpError(400, "Choose a valid PDF resume without embedded scripts or attachments, no larger than 4 MB.");
  }
}

export async function uploadAsset(client: SupabaseClient, userId: string, file: File, kind: "image" | "pdf") {
  storage();
  const original = new Uint8Array(await file.arrayBuffer());
  if (!original.length || original.length > MAX_FILE_BYTES) throw new HttpError(413, "Choose a file no larger than 4 MB.");
  const id = randomUUID();
  let bytes: Uint8Array;
  let dimensions: ImageDimensions | undefined;
  if (kind === "image") {
    const { IMAGE_TYPES, normalizePreview } = await import("../cms/images.server");
    if (!IMAGE_TYPES.includes(file.type as typeof IMAGE_TYPES[number])) throw new HttpError(415, "Choose a JPEG, PNG, or WebP image.");
    const normalized = await normalizePreview(original);
    bytes = normalized.bytes;
    dimensions = { width: normalized.width, height: normalized.height };
    await putVerified(`work/originals/${id}`, original, file.type);
  } else {
    if (file.type !== "application/pdf") throw new HttpError(415, "Choose a PDF resume.");
    validatePdf(original);
    bytes = original;
  }
  const contentType = kind === "image" ? "image/webp" : "application/pdf";
  const key = kind === "image" ? `work/images/${id}.webp` : `work/resumes/${id}.pdf`;
  const hash = await putVerified(key, bytes, contentType);
  const { error } = await client.from("anya_work_assets").insert({
    id, kind, storage_key: key, sha256: hash, size: bytes.length, content_type: contentType, created_by: userId,
    ...(dimensions && { width: dimensions.width, height: dimensions.height }),
  });
  // Orphaned verified objects are retained, never broadly deleted on failure.
  databaseError(error);
  return { id, url: `/api/admin/publishing/images/${id}` };
}

async function registeredAsset(client: SupabaseClient, id: string, kind: "image" | "pdf") {
  identifier(id);
  const { data, error } = await client.from("anya_work_assets").select("id, kind, storage_key, sha256, size, content_type")
    .eq("id", id).eq("kind", kind).maybeSingle();
  databaseError(error);
  if (!data) throw new HttpError(404, "File not found.");
  const asset = data as Asset;
  const expectedKey = kind === "image" ? `work/images/${id}.webp` : `work/resumes/${id}.pdf`;
  if (asset.storage_key !== expectedKey) throw new HttpError(503, "The stored file could not be verified.");
  return asset;
}

export async function readAsset(client: SupabaseClient, id: string, kind: "image" | "pdf") {
  const asset = await registeredAsset(client, id, kind);
  return { asset, bytes: await readVerified(asset.storage_key, asset.size, asset.sha256) };
}

export async function hasStoredResume(id: string, size: number, signal: AbortSignal): Promise<boolean> {
  identifier(id);
  if (!Number.isInteger(size) || size < 1 || size > MAX_FILE_BYTES) return false;
  const { client, bucket } = storage(1);
  const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: `work/resumes/${id}.pdf` }), {abortSignal:signal});
  return head.ContentLength === size;
}

export function assetResponse(bytes: Uint8Array, kind: "image" | "pdf"): Response {
  return new Response(Buffer.from(bytes), { headers: {
    "Content-Type": kind === "pdf" ? "application/pdf" : "image/webp",
    "Content-Length": String(bytes.length),
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox; default-src 'none'",
    ...(kind === "pdf" ? { "Content-Disposition": 'attachment; filename="Anya-Kasuri-Resume.pdf"' } : {}),
  } });
}

/** Only registered Anya keys. No bucket listing, caller-supplied paths or
 * published deletes. Recheck after reservation and on ambiguous retries. */
export async function prepareFileRemoval(kind: "image" | "pdf" | "homepage", id: string, pending: boolean) {
  identifier(id);
  const { client, bucket } = storage(1);
  const published = env("R2_PUBLISHED_BUCKET");
  if (bucket !== "anya-portfolio-staging" || published !== "anya-portfolio") {
    throw new HttpError(503, "The Anya storage location could not be verified.");
  }
  const keys = kind === "homepage" ? [`ready/${id}.webp`, `incoming/${id}`]
    : kind === "image" ? [`work/images/${id}.webp`, `work/originals/${id}`] : [`work/resumes/${id}.pdf`];
  async function head(Bucket: string, Key: string) {
    try { return await client.send(new HeadObjectCommand({ Bucket, Key })); }
    catch (error) {
      if (error instanceof Error && error.name === "NotFound" && "$metadata" in error &&
          (error.$metadata as { httpStatusCode?: number }).httpStatusCode === 404) return null;
      throw error;
    }
  }
  await client.send(new HeadBucketCommand({ Bucket: bucket }));
  async function verifyPrivate() {
    if (kind !== "homepage") return;
    await client.send(new HeadBucketCommand({ Bucket: published }));
    if (await head(published!, `previews/${id}.webp`)) throw new HttpError(409, "This image has a public copy.");
  }
  await verifyPrivate();
  const files = await Promise.all(keys.map(async (Key, index) => {
    const entry = await head(bucket, Key);
    if (!entry && pending) return null;
    if (!entry?.ETag || !/^"[^"\r\n]+"$/.test(entry.ETag) ||
        !entry.ContentLength || !Number.isSafeInteger(entry.ContentLength) || entry.ContentLength < 1 || entry.ContentLength > 5 * 1024 * 1024 ||
        (!(kind === "homepage" && index === 1) && !/^[a-f0-9]{64}$/.test(entry.Metadata?.sha256 || ""))) {
      throw new HttpError(409, "File ownership could not be verified. Reload Media to check the upload.");
    }
    return { key: Key, etag: entry.ETag, hash: entry.Metadata?.sha256 ?? null, size: entry.ContentLength };
  }));
  const scope = sha256(Buffer.from(JSON.stringify([localS3Endpoint() || env("R2_ACCOUNT_ID"), bucket, published])));
  const inventory = { scope, files };
  async function remove(reserved: typeof inventory) {
    if (reserved?.scope !== scope || reserved.files?.length !== files.length || files.some((file, index) => {
      const original = reserved.files[index];
      return !original || original.key !== keys[index] || (file && (file.etag !== original.etag ||
        file.hash !== original.hash || file.size !== original.size));
    })) throw new HttpError(409, "The stored file changed. Cleanup is paused.");
    await verifyPrivate();
    for (const [index, file] of reserved.files.entries()) {
      if (!file || !files[index]) continue;
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: file.key, IfMatch: file.etag }));
    }
    for (const key of keys) {
      if (await head(bucket, key)) throw new HttpError(503, "Removal is still pending.");
    }
  }
  return { inventory, remove };
}
