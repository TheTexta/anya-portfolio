import type { WorkPost } from "./publishing-api";
import type { loadPublicationImpact } from "../lib/publishing/impact.server";
import { detailFields, type ProjectDetails } from "../lib/publishing/project-details";

export type PublicationImpact = Awaited<ReturnType<typeof loadPublicationImpact>>;
export type ProjectDraft = Required<Pick<WorkPost, "title" | "categoryId" | "blocks" | "projectDetails">>;

export function describeDetails(details?: ProjectDetails) {
  return detailFields.flatMap(({key, label}) => details?.[key] ? [`${label}: ${details[key]}`] : []);
}

export function describePublication(draft: Readonly<ProjectDraft>, slug: string, categoryName: string, replacing: boolean) {
  let images = 0;
  let films = 0;
  const filmText: string[] = [];
  draft.blocks.forEach((block, index) => {
    if (block.type === "image") images++;
    if (block.type !== "video") return;
    films++;
    const alternatives = [
      block.track && `${block.track.kind} (${block.track.language})`,
      block.transcript && "transcript",
    ].filter(Boolean);
    if (alternatives.length) filmText.push(`Block ${index + 1}: ${alternatives.join(", ")}`);
  });
  const media = [
    images && "Required image descriptions are present.",
    films && "All films are ready to publish.",
  ].filter(Boolean).join(" ");
  return [
    `“${draft.title}” · ${categoryName}`,
    `Public address: /work/${slug}`,
    ...describeDetails(draft.projectDetails),
    ...filmText,
    `${draft.blocks.length} blocks in reading order · ${images} images · ${films} films`,
    media || "No media attached.",
    ...(replacing ? ["This replaces the version currently live."] : []),
  ].join("\n");
}

export function describePublicationImpact(impact: PublicationImpact, slug: string, title: string): string[] {
  const destination = (project: PublicationImpact["biography"][number]["before"], isNew = false) =>
    project ? `“${isNew && project.slug === slug ? title : project.title}”` : "plain text";
  return [
    ...impact.placements.map(item => {
      const name = item.slug === slug ? title : item.title;
      const change = item.before === item.after
        ? `${item.after} stays in place with updated content.`
        : `${item.before ?? "Hidden"} → ${item.after}.`;
      return `Selected work, placement ${item.slot}: ${name}${item.label ? ` (${item.label})` : ""}. ${change}`;
    }),
    ...impact.biography.map(item => {
      let before = destination(item.before);
      let after = destination(item.after, true);
      const sameProject = item.before?.slug === item.after?.slug;
      if (item.before && item.after && before === after && !sameProject) {
        before += ` (/work/${item.before.slug})`;
        after += ` (/work/${item.after.slug})`;
      }
      return `Biography “${item.phrase}” (${item.automatic ? "newest in category" : "specific project"}): ` +
        (sameProject ? `still links to ${after}.` : `${before} → ${after}.`);
    }),
  ];
}

/** Plain-text comparison includes reading order, links and IDs; never media URLs. */
export function describeDraft(draft: Pick<WorkPost, "title" | "categoryId" | "blocks" | "projectDetails">, categoryName: (id: string | null) => string) {
  return [
    `Title: ${draft.title}`,
    `Category: ${categoryName(draft.categoryId)}`,
    ...describeDetails(draft.projectDetails),
    ...draft.blocks.map((block, index) => {
      const prefix = `${index + 1}. ${block.type}`;
      if (block.type === "paragraph" || block.type === "heading") {
        return `${prefix}\n${block.text}${block.links?.length ? `\nLinks: ${block.links.map(link => `${block.text.slice(link.start, link.end)} → ${link.href}`).join("\n")}` : ""}`;
      }
      const lines = [prefix, block.type === "image" ? block.assetId : block.videoId];
      if (block.type === "image") lines.push(block.decorative ? "Decorative image" : `Description: ${block.alt}`);
      if (block.caption) lines.push(`Caption: ${block.caption}`);
      if (block.type === "video") {
        if (block.track) lines.push(`${block.track.kind} (${block.track.language}): ${block.track.vtt}`);
        if (block.transcript) lines.push(`Transcript: ${block.transcript}`);
      }
      return lines.join("\n");
    }),
  ].join("\n\n");
}
