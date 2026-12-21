export const sharedMediaBase = "/api/admin/dextery-media";
export const sharedMediaTypes = [
  "image/jpeg", "image/png", "image/webp", "image/avif", "image/gif",
  "audio/mpeg", "audio/wav", "audio/ogg", "audio/mp4", "application/pdf",
];

export const sharedMediaKinds = {
  image: { name: "Image", label: "Shared images" },
  gif: { name: "GIF", label: "Shared GIFs" },
  audio: { name: "Audio", label: "Shared audio" },
  document: { name: "Document", label: "Shared documents" },
};

export function isSharedMediaKind(kind: unknown): kind is keyof typeof sharedMediaKinds {
  return typeof kind === "string" && Object.hasOwn(sharedMediaKinds, kind);
}

export function isSharedMediaType(type: unknown): type is string {
  return typeof type === "string" && sharedMediaTypes.includes(type);
}
