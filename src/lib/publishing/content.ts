import { HttpError } from "../cms/http.server";

export type WorkLink = { start: number; end: number; href: string };
export type WorkBlock =
  | { type: "paragraph" | "heading"; text: string; links?: WorkLink[] }
  | { type: "image"; assetId: string; alt: string; caption?: string; url?: string }
  | { type: "video"; videoId: string; caption?: string; playbackUrl?: string; posterUrl?: string };

export const DEFAULT_CATEGORIES = [
  { id: "00000000-0000-4000-8000-000000000101", name: "Film projects" },
  { id: "00000000-0000-4000-8000-000000000102", name: "Social media" },
  { id: "00000000-0000-4000-8000-000000000103", name: "TVM Productions" },
] as const;

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const VIDEO_ID = /^[a-zA-Z0-9_-]{1,128}$/;

export function text(value: unknown, name: string, max: number, required = true): string {
  if (typeof value !== "string" || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value) ||
      (required && !value.trim())) throw new HttpError(400, `${name} is missing or too long.`);
  return value;
}

export function identifier(value: unknown): string {
  if (typeof value !== "string" || !UUID.test(value)) throw new HttpError(400, "This item could not be found.");
  return value;
}

export function revision(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0 || (value as number) > 2_000_000_000) {
    throw new HttpError(400, "Reload this post before saving.");
  }
  return value as number;
}

export function parseLinks(value: unknown, content: string): WorkLink[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > 100) throw new HttpError(400, "Invalid text links.");
  const links = value.map((item): WorkLink => {
    if (!item || !Number.isInteger(item.start) || !Number.isInteger(item.end) ||
        item.start < 0 || item.end <= item.start || item.end > content.length) throw new HttpError(400, "Invalid text link range.");
    const href = text(item.href, "Link address", 2048);
    let url: URL;
    try { url = new URL(href); } catch { throw new HttpError(400, "Use a complete HTTP or HTTPS link."); }
    if (!/^https?:\/\//i.test(href) || !["http:", "https:"].includes(url.protocol) || url.username || url.password ||
        /^https?:\/\/[^/?#]*@/i.test(href) || /[\s\\]/.test(href) || url.href.length > 2048) {
      throw new HttpError(400, "Use a complete HTTP or HTTPS link without credentials.");
    }
    // A range must not split either half of a UTF-16 surrogate pair.
    for (const offset of [item.start, item.end]) {
      if (offset > 0 && offset < content.length && /[\uD800-\uDBFF]/.test(content[offset - 1]!) &&
          /[\uDC00-\uDFFF]/.test(content[offset]!)) throw new HttpError(400, "A text link must include whole characters.");
    }
    return { start: item.start, end: item.end, href: url.href };
  }).sort((a, b) => a.start - b.start);
  if (links.some((link, index) => index > 0 && link.start < links[index - 1]!.end)) {
    throw new HttpError(400, "Text links must not overlap.");
  }
  return links;
}

/** Persist identifiers and text only; client-supplied media URLs are never trusted. */
export function parseBlocks(value: unknown): WorkBlock[] {
  if (!Array.isArray(value) || value.length > 200) throw new HttpError(400, "Use no more than 200 content blocks.");
  let length = 0;
  const blocks = value.map((item): WorkBlock => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new HttpError(400, "Invalid content block.");
    const caption = item.caption === undefined ? {} : { caption: text(item.caption, "Caption", 2000, false) };
    if (item.type === "paragraph" || item.type === "heading") {
      const content = text(item.text, "Text", item.type === "heading" ? 200 : 20_000);
      length += content.length;
      const links = parseLinks(item.links, content);
      return { type: item.type, text: content, ...(links === undefined ? {} : { links }) };
    }
    if (item.type === "image") return {
      type: "image", assetId: identifier(item.assetId), alt: text(item.alt, "Image description", 500), ...caption,
    };
    if (item.type === "video" && typeof item.videoId === "string" && VIDEO_ID.test(item.videoId)) {
      return { type: "video", videoId: item.videoId, ...caption };
    }
    throw new HttpError(400, "Invalid content block.");
  });
  const serialized = JSON.stringify(blocks);
  if (length > 60_000 || serialized.length > 80_000 || new TextEncoder().encode(serialized).length > 140_000) {
    throw new HttpError(400, "This post is too long.");
  }
  return blocks;
}

export function mediaIds(blocks: WorkBlock[], kind: "image" | "video"): string[] {
  return [...new Set(blocks.flatMap((block) =>
    kind === "image" && block.type === "image" ? [block.assetId] :
    kind === "video" && block.type === "video" ? [block.videoId] : []))];
}

export function slugBase(title: string): string {
  return title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80).replace(/-$/, "") || "work";
}
