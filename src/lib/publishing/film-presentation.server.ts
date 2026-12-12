import aqualung from "../../assets/aqualung.webp?inline";
import huji from "../../assets/the-huji-motion.webp?inline";
import cinema from "../../assets/ssmu-open-air-cinema.webp?inline";

// These three uploads open on black. Keep the replacement stills in the
// published page response, and never apply an edit to a replacement upload.
type Presentation = { start: number; poster: string; crop?: number };
export const filmPresentation = new Map<string, Presentation>([
  // Aqualung's 1080p encode has ~131px of letterboxing on each edge.
  ["992d9444-d7ca-46c8-8469-2fe2d863c161", { start: 6.15, poster: aqualung, crop: 1920 / 816 }],
  ["90f66ab3-c85d-46f5-9108-967b53469bbf", { start: 0.64, poster: huji }],
  ["f75bfbd1-8dfc-4b61-b154-e181e062ae7e", { start: 4.72, poster: cinema }],
]);
