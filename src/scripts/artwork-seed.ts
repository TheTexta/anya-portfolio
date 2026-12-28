type FoldSeed = [number, number, number, number];

function isFoldSeed(value: unknown): value is FoldSeed {
  return Array.isArray(value) && value.length === 4
    && value.every(part => typeof part === "number" && part >= -1 && part <= 1);
}

export function foldSeed(): FoldSeed {
  // Match the fallback poster across new snapshots and preview widths.
  if (document.body.hasAttribute("data-private-preview")) return [0, 0, 0, 0];
  const previous: unknown = history.state?.foldSeed;
  const [navigation] = performance.getEntriesByType("navigation");
  const next = () => Math.random() * 2 - 1;
  const returning = navigation instanceof PerformanceNavigationTiming && navigation.type === "back_forward";
  const seed: FoldSeed = returning && isFoldSeed(previous) ? previous : [next(), next(), next(), next()];
  const remember = () => history.replaceState({ ...history.state, foldSeed: seed }, "");
  window.addEventListener("hashchange", remember);
  remember();
  return seed;
}
