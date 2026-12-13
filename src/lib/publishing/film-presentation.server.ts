import aqualung from "../../assets/aqualung.webp?inline";
import huji from "../../assets/the-huji-motion.webp?inline";
import cinema from "../../assets/ssmu-open-air-cinema.webp?inline";

// Key edits by upload so a replacement film always gets its own defaults.
type Presentation = {
  start?: number;
  poster?: string;
  crop?: number;
  position?: string;
  cropUntil?: number;
};
export const filmPresentation = new Map<string, Presentation>([
  // Aqualung's 1080p encode has ~131px of letterboxing on each edge.
  ["992d9444-d7ca-46c8-8469-2fe2d863c161", { start: 6.15, poster: aqualung, crop: 1920 / 816 }],
  // Love, Birds: trim 42px above and 30px below at 1080p, including the soft edges.
  ["814e4e41-a3f1-48c9-b71f-e0a83cb81f68", {
    crop: 1920 / 1008, position: `50% ${42 / 72 * 100}%`, cropUntil: 214 + 5 / 24,
  }],
  ["90f66ab3-c85d-46f5-9108-967b53469bbf", { start: 0.64, poster: huji }],
  ["f75bfbd1-8dfc-4b61-b154-e181e062ae7e", { start: 4.72, poster: cinema }],
]);
