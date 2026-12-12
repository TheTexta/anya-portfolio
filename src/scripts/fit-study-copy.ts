// The link has its own row. Fit only the excerpt, before measuring animated words.
export function fitStudyCopy(box: HTMLElement) {
  const copy = box.querySelector("span")!;
  const full = copy.textContent ?? "";
  if (!full) return;
  let width = 0;
  let lastHeight = 0;

  function fit() {
    // Stacked copy has a CSS line clamp instead of a fixed space to fill.
    if (getComputedStyle(box).contain === "none") {
      if (copy.textContent !== full) copy.textContent = full;
      width = 0;
      return;
    }
    const height = copy.clientHeight;
    if (!height || (width === copy.clientWidth && lastHeight === height)) return;
    width = copy.clientWidth;
    lastHeight = height;
    copy.textContent = full;
    if (copy.scrollHeight <= height) return;

    // Search for the longest prefix that fits with an ellipsis.
    const characters = Array.from(full);
    let low = 0;
    let high = characters.length;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      copy.textContent = characters.slice(0, mid).join("") + "…";
      if (copy.scrollHeight <= height) low = mid;
      else high = mid - 1;
    }
    let end = characters.slice(0, low).join("");
    if (characters[low] !== " ") end = end.replace(/ \S*$/, "");
    copy.textContent = `${end.trimEnd().replace(/[.,;:]+$/, "")}…`;
  }

  new ResizeObserver(fit).observe(copy);
  document.fonts.ready.then(() => {
    width = 0;
    fit();
  });
  return fit;
}
