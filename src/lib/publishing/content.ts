import { HttpError } from "../cms/http.server";
import { detailFields, type ProjectDetails } from "./project-details";
import { trackProblem, type FilmTrack } from "./film-text";

export type WorkLink = { start: number; end: number; href: string };
export type ImageDimensions = { width: number; height: number };
export type WorkBlock =
  | { type: "paragraph"; text: string; links?: WorkLink[] }
  | { type: "heading"; text: string; links?: WorkLink[] }
  | { type: "image"; assetId: string; alt: string; decorative?: true; caption?: string; url?: string; dimensions?: ImageDimensions }
  | { type: "video"; videoId: string; caption?: string; track?: FilmTrack; transcript?: string; playbackUrl?: string; posterUrl?: string };

export { DEFAULT_CATEGORIES } from "./categories";

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const VIDEO_ID = /^[a-zA-Z0-9_-]{1,128}$/;

export function text(value: unknown, name: string, max: number, required = true): string {
  if (typeof value !== "string" || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value) ||
      (required && !value.trim())) throw new HttpError(400, `${name} is missing or too long.`);
  return value;
}

export function parseProjectDetails(value: unknown = {}, options?: { preview?: boolean }): ProjectDetails {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(name => !detailFields.some(field => field.key === name))) {
    throw new HttpError(400, "Invalid project details.");
  }
  const details: ProjectDetails = {};
  for (const { key, label, max } of detailFields) {
    if (Object.hasOwn(value, key)) details[key] = text(Reflect.get(value, key), label, max).trim();
  }
  if (details.year && !options?.preview && !/^[0-9]{4}$/.test(details.year)) throw new HttpError(400, "Use four digits for the production year.");
  return details;
}

export function identifier(value: unknown): string {
  if (typeof value !== "string" || !UUID.test(value)) throw new HttpError(400, "This item could not be found.");
  return value;
}

export function revision(value: unknown): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0 || (value as number) > 2_000_000_000) {
    throw new HttpError(400, "Check the latest saved project before saving.");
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

function parseTrack(value: unknown): FilmTrack {
  if (!value || typeof value !== "object" || !("kind" in value && "language" in value && "vtt" in value) ||
      (value.kind !== "captions" && value.kind !== "subtitles")) throw new HttpError(400, "Invalid film track.");
  const track = { kind: value.kind, language: text(value.language, "Track language", 63), vtt: text(value.vtt, "WebVTT", 80000) } satisfies FilmTrack;
  const problem = trackProblem(track);
  if (problem) throw new HttpError(400, problem);
  return track;
}

function isImageDimension(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 1024;
}

export function parseImageDimensions(value: unknown): ImageDimensions | undefined {
  if (!value || typeof value !== "object" || !("width" in value && "height" in value)) return undefined;
  const { width, height } = value;
  return isImageDimension(width) && isImageDimension(height) ? { width, height } : undefined;
}

export function parseBlocks(value: unknown, { stored = false, preview = false } = {}): WorkBlock[] {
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
    if (item.type === "image") {
      if (item.decorative !== undefined && (item.decorative !== true || item.alt !== "")) {
        throw new HttpError(400, "Decorative images need an empty description.");
      }
      return {
        type: "image", assetId: identifier(item.assetId),
        ...(item.decorative ? { decorative: true, alt: "" } : { alt: text(item.alt, "Image description", 500, !preview) }),
        ...caption,
      };
    }
    if (item.type === "video" && typeof item.videoId === "string" && VIDEO_ID.test(item.videoId)) {
      return { type: "video", videoId: item.videoId, ...caption,
        ...(item.track === undefined ? {} : { track: parseTrack(item.track) }),
        ...(item.transcript === undefined ? {} : { transcript: text(item.transcript, "Transcript", 80000) }) };
    }
    throw new HttpError(400, "Invalid content block.");
  });
  const serialized = JSON.stringify(blocks);
  if (length > 60_000 || serialized.length > 80_000 || new TextEncoder().encode(serialized).length > 140_000) {
    throw new HttpError(400, "This project is too long.");
  }
  return stored || preview ? blocks.map((block, index) => {
    if (block.type !== "image") return block;
    const dimensions = parseImageDimensions(value[index].dimensions);
    return dimensions ? { ...block, dimensions } : block;
  }) : blocks;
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
