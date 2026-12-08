/** Resolution identities survive manifest reordering and private URL renewal. */
export type VideoResolution = { width: number; height: number; bitrate?: number };
export type VideoResolutionChoice = { id: string; label: string; index: number };
export type VideoVariant = VideoResolution & { url: string; codecs?: string };

function dimensions(width: number, height: number) {
  return Number.isSafeInteger(width) && Number.isSafeInteger(height) && width > 0 && height > 0 && width <= 65536 && height <= 65536;
}

/** Keep the highest-bitrate eligible rendition at each native resolution. */
export function videoResolutionChoices(levels: readonly VideoResolution[]): VideoResolutionChoice[] {
  const choices = new Map<string, VideoResolutionChoice>();
  levels.forEach((level, index) => {
    if (!dimensions(level.width, level.height)) return;
    const id = `${level.width}x${level.height}`;
    const previous = choices.get(id);
    if (!previous || (level.bitrate ?? 0) > (levels[previous.index]!.bitrate ?? 0)) {
      // The short edge gives portrait films the same familiar quality labels.
      choices.set(id, { id, label: `${Math.min(level.width, level.height)}p`, index });
    }
  });
  return [...choices.values()].sort((a, b) => {
    const left = levels[a.index]!, right = levels[b.index]!;
    return Math.min(right.width, right.height) - Math.min(left.width, left.height) ||
      right.width * right.height - left.width * left.height || a.id.localeCompare(b.id);
  });
}

/** Parse only explicit variant URIs: never reuse a master's private signature. */
export function parseVideoMaster(text: string, masterUrl: string): VideoVariant[] {
  if (text.length > 1_000_000 || !text.trimStart().startsWith("#EXTM3U")) return [];
  const variants: VideoVariant[] = [];
  let attributes: Record<string, string> | undefined;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("#EXT-X-STREAM-INF:")) {
      attributes = {};
      for (const match of line.slice(18).matchAll(/(?:^|,)\s*([A-Z0-9-]+)=("[^"]*"|[^,]*)/g)) {
        attributes[match[1]!] = match[2]!.replace(/^"|"$/g, "");
      }
    } else if (line && !line.startsWith("#") && attributes) {
      const entry = attributes;
      attributes = undefined;
      const resolution = /^(\d+)x(\d+)$/.exec(entry.RESOLUTION ?? "");
      if (!resolution || entry.AUDIO) continue; // A bare external-audio variant would lose its soundtrack.
      const width = Number(resolution[1]), height = Number(resolution[2]);
      if (!dimensions(width, height) || /[\u0000-\u0020\\]/.test(line)) continue;
      try {
        const url = new URL(line, masterUrl);
        if (!["https:", "http:"].includes(url.protocol) || url.username || url.password) continue;
        const bitrate = Number(entry["AVERAGE-BANDWIDTH"] ?? entry.BANDWIDTH);
        variants.push({ width, height, url: url.href,
          ...(Number.isFinite(bitrate) && bitrate > 0 ? { bitrate } : {}),
          ...(entry.CODECS ? { codecs: entry.CODECS } : {}) });
      } catch { /* Bad metadata must not prevent the master from playing. */ }
    }
  }
  return variants;
}
