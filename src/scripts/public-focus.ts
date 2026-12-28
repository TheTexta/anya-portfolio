const header = document.querySelector("body > header");

function revealFocus(target: HTMLElement) {
  if (document.activeElement !== target || !target.matches(":focus-visible")) return;
  const menu = target.closest<HTMLElement>("[data-focus-scroll], .video-player__quality-menu");
  if (!menu && (header?.contains(target) || target.matches(".skip-link"))) return;

  const style = getComputedStyle(target);
  const outline = style.outlineStyle === "none" ? 0 :
    Math.max(0, parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset));
  const fullscreen = target.closest(".video-player[data-fullscreen='true']");

  function revealWithin(scroller: HTMLElement | Window, top: number, bottom: number) {
    const rect = target.getBoundingClientRect();
    const first = target.getClientRects()[0] ?? rect;
    // When a wrapped link is taller than the available space, show its beginning.
    const above = rect.top - outline - top;
    const below = rect.bottom + outline - bottom;
    const delta = rect.height + 2 * outline > bottom - top
      ? first.top - outline - top
      : above < 0 ? above : Math.max(0, below);
    if (delta) scroller.scrollBy({ top: Math.sign(delta) * Math.ceil(Math.abs(delta)), behavior: "instant" });
  }

  if (menu) {
    const top = menu.getBoundingClientRect().top + menu.clientTop;
    revealWithin(menu, top, top + menu.clientHeight);
  }
  if (!fullscreen && !header?.contains(target)) {
    revealWithin(window, Math.max(0, header?.getBoundingClientRect().bottom ?? 0), window.innerHeight);
  }
}

document.addEventListener("focusin", event => {
  const target = event.target;
  if (!(target instanceof HTMLElement) || target.tabIndex < 0) return;
  // Let native scrolling and disclosure layout settle before measuring.
  requestAnimationFrame(() => revealFocus(target));
});
