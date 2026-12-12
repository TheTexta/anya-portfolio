import type { WorkBlock } from "./publishing-api";

/** Plain-text comparison includes reading order, links and IDs; never media URLs. */
export function describeDraft(draft: { title: string; categoryId: string | null; blocks: WorkBlock[] }, categoryName: (id: string | null) => string) {
  return [
    `Title: ${draft.title}`,
    `Category: ${categoryName(draft.categoryId)}`,
    ...draft.blocks.map((block, index) => {
      const prefix = `${index + 1}. ${block.type}`;
      if (block.type === "paragraph" || block.type === "heading") {
        return `${prefix}\n${block.text}${block.links?.length ? `\nLinks: ${block.links.map(link => `${block.text.slice(link.start, link.end)} → ${link.href}`).join("\n")}` : ""}`;
      }
      return `${prefix}\n${block.type === "image" ? `${block.assetId}\nDescription: ${block.alt}` : block.videoId}${block.caption ? `\nCaption: ${block.caption}` : ""}`;
    }),
  ].join("\n\n");
}
