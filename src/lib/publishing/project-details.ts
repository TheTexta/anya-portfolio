import type { WorkBlock } from "./content";

export const detailFields = [
  { key: "role", label: "Anya’s role", max: 120 },
  { key: "organisation", label: "Client or organisation", max: 120 },
  { key: "year", label: "Production year", max: 4 },
  { key: "homepageExcerpt", label: "Homepage excerpt", max: 600 },
] as const;

export type ProjectDetails = Partial<Record<typeof detailFields[number]["key"], string>>;

export function projectCredit({ role, organisation, year }: ProjectDetails) {
  return [role, organisation, year].filter(Boolean).join(" · ");
}

export function projectContent(title: string, blocks: WorkBlock[]) {
  const at = blocks[0]?.type === "image" || blocks[0]?.type === "video" ? 1 : 0;
  const authored = blocks[at];
  const repeatsTitle = (authored?.type === "heading" || authored?.type === "paragraph") &&
    authored.text.trim() === title.trim();
  return [
    ...blocks.slice(0, at),
    { type: "title" as const, links: repeatsTitle ? authored.links : undefined, text: repeatsTitle ? authored.text : title },
    ...blocks.slice(at + Number(repeatsTitle)),
  ];
}
