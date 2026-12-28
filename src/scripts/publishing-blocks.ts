import { safeLink, type InlineLink, type WorkBlock } from "./publishing-api";

export type BodyInline =
  | { type: "text"; text: string; styles: Record<string, never> }
  | { type: "link"; href: string; content: { type: "text"; text: string; styles: Record<string, never> }[] };
export interface BodyBlock {
  id?: string;
  type: "paragraph" | "heading" | "image" | "video";
  props?: Record<string, unknown>;
  content?: BodyInline[];
  children?: BodyBlock[];
}

/** JavaScript slice/length intentionally use the API's UTF-16 offsets. */
export function textToInline(text: string, links: InlineLink[] = []): BodyInline[] {
  const result: BodyInline[] = [];
  let position = 0;
  const plain = (value: string) => ({ type: "text" as const, text: value, styles: {} });
  for (const link of [...links].sort((a, b) => a.start - b.start)) {
    if (link.start < position || link.end <= link.start || link.end > text.length || !safeLink(link.href)) continue;
    if (link.start > position) result.push(plain(text.slice(position, link.start)));
    result.push({ type: "link", href: link.href, content: [plain(text.slice(link.start, link.end))] });
    position = link.end;
  }
  if (position < text.length) result.push(plain(text.slice(position)));
  return result;
}

export function inlineToText(content: readonly BodyInline[] = []): { text: string; links?: InlineLink[] } {
  let text = "";
  const links: InlineLink[] = [];
  for (const item of content) {
    const start = text.length;
    text += item.type === "link" ? item.content.map((part) => part.text).join("") : item.text;
    if (item.type === "link" && text.length > start && safeLink(item.href)) {
      const previous = links.at(-1);
      if (previous?.end === start && previous.href === item.href) previous.end = text.length;
      else links.push({ start, end: text.length, href: item.href });
    }
  }
  return { text, ...(links.length ? { links } : {}) };
}

export function toBodyBlocks(blocks: WorkBlock[]): BodyBlock[] {
  return blocks.map<BodyBlock>((block) => {
    if (block.type === "paragraph" || block.type === "heading") {
      return { type: block.type, ...(block.type === "heading" ? { props: { level: 2 } } : {}), content: textToInline(block.text, block.links) };
    }
    if (block.type === "image") return { type: "image", props: { assetId: block.assetId, url: block.url || "", alt: block.alt,
      ...block.dimensions, ...(block.decorative && { decorative: true }), caption: block.caption || "" } };
    return { type: "video", props: { videoId: block.videoId, playbackUrl: block.playbackUrl || "", posterUrl: block.posterUrl || "", caption: block.caption || "",
      ...(block.track && { trackKind: block.track.kind, language: block.track.language, vtt: block.track.vtt }),
      ...(block.transcript && { transcript: block.transcript }) } };
  });
}

export function fromBodyBlocks(blocks: readonly BodyBlock[]): WorkBlock[] {
  const result: WorkBlock[] = [];
  for (const block of blocks) {
    const props = block.props || {};
    if (block.type === "paragraph" || block.type === "heading") {
      result.push({ type: block.type, ...inlineToText(block.content) });
    } else if (block.type === "image") {
      result.push({ type: "image", assetId: String(props.assetId || ""),
        ...(typeof props.width === "number" && typeof props.height === "number" && props.width > 0 && props.height > 0 &&
          { dimensions: { width: props.width, height: props.height } }),
        ...(props.decorative === true ? { decorative: true, alt: "" } : { alt: String(props.alt || "") }),
        ...(props.url ? { url: String(props.url) } : {}), ...(props.caption ? { caption: String(props.caption) } : {}) });
    } else if (block.type === "video") {
      result.push({ type: "video", videoId: String(props.videoId || ""),
        ...(props.playbackUrl ? { playbackUrl: String(props.playbackUrl) } : {}),
        ...(props.posterUrl ? { posterUrl: String(props.posterUrl) } : {}),
        ...(props.caption ? { caption: String(props.caption) } : {}),
        ...(props.vtt ? { track: { kind: props.trackKind === "subtitles" ? "subtitles" : "captions",
          language: String(props.language ?? "en"), vtt: String(props.vtt) } } : {}),
        ...(props.transcript ? { transcript: String(props.transcript) } : {}) });
    }
    // Keyboard/paste-created nesting is flattened in reading order; the site stores an ordered body.
    if (block.children?.length) result.push(...fromBodyBlocks(block.children));
  }
  return result;
}
