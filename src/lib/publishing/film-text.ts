export type FilmTrack = { kind: "captions" | "subtitles"; language: string; vtt: string };

export function trackSource(track: FilmTrack) {
  return `data:text/vtt;charset=utf-8,${encodeURIComponent(track.vtt)}`;
}

function timestamp(value: string) {
  if (!/^(?:\d{2,}:)?[0-5]\d:[0-5]\d\.\d{3}$/.test(value)) return NaN;
  return value.split(":").reduce((seconds, part) => seconds * 60 + Number(part), 0);
}

export function trackProblem({ language, vtt }: FilmTrack) {
  if (!/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/.test(language) || language.length > 63) {
    return "Enter the track language, such as en or fr-CA.";
  }
  try { Intl.getCanonicalLocales(language); } catch { return "Enter a valid track language."; }
  const [header, ...blocks] = vtt.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").trimEnd().split(/\n{2,}/);
  if (!header || !/^WEBVTT(?:[ \t].*)?$/.test(header) || header.includes("-->")) {
    return "Start the track with WEBVTT followed by a blank line.";
  }
  let previous = -1;
  for (const block of blocks) {
    if (/^NOTE(?:[ \t\n]|$)/.test(block)) continue;
    if (/^(?:STYLE|REGION)[ \t]*\n/.test(block) && !block.includes("-->")) {
      if (previous >= 0) return "Place WebVTT STYLE and REGION blocks before the first cue.";
      continue;
    }
    const lines = block.split("\n");
    const timing = lines[0]?.includes("-->") ? 0 : 1;
    const match = lines[timing]?.match(/^(\S+)[ \t]+-->[ \t]+(\S+)(?:[ \t].*)?$/);
    const start = timestamp(match?.[1] ?? "");
    const end = timestamp(match?.[2] ?? "");
    if (!(start >= previous && end > start && Number.isFinite(end)) ||
        !lines.slice(timing + 1).join("").trim() || lines.slice(timing + 1).some(line => line.includes("-->"))) {
      return "Use timed WebVTT cues in order, with text and a blank line between cues.";
    }
    previous = start;
  }
  return previous < 0 ? "Add at least one timed WebVTT cue." : "";
}
