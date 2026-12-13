import type { WorkIndex } from "../publishing/public.server";

const frames = import.meta.glob<{ src: string }>("../../assets/contact-stills/*.webp", { eager: true, import: "default" });

export function contactFrames(index: WorkIndex | null) {
  const published = new Set(index?.categories.flatMap(group => group.posts.map(post => post.slug)));
  return Object.entries(frames)
    .filter(([path]) => published.has(path.split("/").pop()!.split("--")[0]!))
    .map(([, image]) => image.src);
}
