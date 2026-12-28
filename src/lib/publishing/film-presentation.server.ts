import aqualung from "../../assets/aqualung.webp?inline";
import huji from "../../assets/the-huji-motion.webp?inline";
import cinema from "../../assets/ssmu-open-air-cinema.webp?inline";

type Presentation = {
  start?: number;
  poster?: string;
  crop?: number;
  position?: string;
  cropUntil?: number;
};
const aqualungUpload = "992d9444-d7ca-46c8-8469-2fe2d863c161";
const loveBirdsUpload = "814e4e41-a3f1-48c9-b71f-e0a83cb81f68";

export const filmPresentation = new Map<string, Presentation>([
  [aqualungUpload, { start: 6.15, poster: aqualung, crop: 1920 / 816 }],
  [loveBirdsUpload, {
    crop: 1920 / 1008, position: `50% ${42 / 72 * 100}%`, cropUntil: 214 + 5 / 24,
  }],
  ["90f66ab3-c85d-46f5-9108-967b53469bbf", { start: 0.64, poster: huji }],
  ["f75bfbd1-8dfc-4b61-b154-e181e062ae7e", { start: 4.72, poster: cinema }],
]);
