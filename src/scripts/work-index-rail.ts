export function initWorkRail(menu: HTMLElement, reduce: MediaQueryList) {
  const header = menu.closest("header")!;
  const categories = Array.from(menu.querySelectorAll<HTMLDetailsElement>("[data-work-category]"));
  const hover = matchMedia("(hover: hover) and (pointer: fine)");
  const animations = new Map<HTMLDetailsElement, Animation>();
  let openedByHover: HTMLDetailsElement | undefined;

  function expanded(details: HTMLDetailsElement) {
    return details.querySelector("summary")!.getAttribute("aria-expanded") === "true";
  }

  function reveal(details: HTMLDetailsElement, open: boolean, instant = false) {
    const summary = details.querySelector("summary")!;
    if (!instant && summary.getAttribute("aria-expanded") === String(open)) return;
    const panel = details.querySelector<HTMLElement>(":scope > [data-fold-panel]")!;
    const previous = animations.get(details);
    const current = previous && getComputedStyle(header).getPropertyValue("--project-edge");
    previous?.cancel();
    animations.delete(details);
    summary.setAttribute("aria-expanded", String(open));
    panel.inert = !open;
    function finish() {
      details.open = open;
      panel.style.removeProperty("--fold-inset");
    }
    if (instant || reduce.matches || !header.animate || !CSS.registerProperty) { finish(); return; }

    // Keep the disclosure open through the exit. Continue the same wipe
    // through the transparent part of the header, including on reversal.
    details.open = true;
    const top = header.offsetHeight;
    const closed = document.body.hasAttribute("data-opening") ? header.style.getPropertyValue("--edge") : `${top}px`;
    const full = `${top + panel.offsetHeight}px`;
    panel.style.setProperty("--fold-inset", `max(0px, 100% + ${top}px - var(--project-edge))`);
    const animation = header.animate({
      "--project-edge": [current || (open ? closed : full), open ? full : closed],
    }, {
      duration: open ? 220 : 160, easing: "cubic-bezier(0.25, 0.55, 0.4, 1)", fill: "both",
    });
    animations.set(details, animation);
    void animation.finished.then(() => {
      if (animations.get(details) !== animation) return;
      animations.delete(details);
      finish();
      animation.cancel();
    }, () => { /* Interrupted by a reversal or a change in motion preference. */ });
  }

  function choose(category: HTMLDetailsElement, open: boolean, instant = false) {
    if (open) for (const other of categories) {
      if (other !== category && expanded(other)) reveal(other, false, instant);
    }
    reveal(category, open, instant);
  }
  reduce.addEventListener("change", () => {
    if (reduce.matches) for (const details of animations.keys()) reveal(details, expanded(details), true);
  });
  for (const category of categories) {
    // Native exclusive disclosure is the no-JS fallback. Motion controls when
    // closing panels actually leave the layout after enhancement.
    category.removeAttribute("name");
    reveal(category, category.open, true);
    category.addEventListener("pointerenter", (event) => {
      if (!hover.matches || event.pointerType === "touch") return;
      // Keep a keyboard user's active link visible if the pointer crosses the rail.
      if (menu.querySelector("a:focus-visible")) return;
      if (!expanded(category)) {
        choose(category, true);
        openedByHover = category;
      }
    });
    category.querySelector("summary")!.addEventListener("click", (event) => {
      // Clicking a transient hover disclosure pins it instead of immediately closing.
      event.preventDefault();
      if (!(event.detail && expanded(category) && openedByHover === category)) choose(category, !expanded(category));
      openedByHover = undefined;
    });
  }
  menu.addEventListener("pointerleave", () => {
    if (openedByHover && !openedByHover.contains(document.activeElement)) {
      reveal(openedByHover, false);
      openedByHover = undefined;
    }
  });
  function dismiss(restoreFocus = false, instant = false) {
    const active = categories.find(expanded);
    if (active) {
      reveal(active, false, instant);
      if (restoreFocus) active.querySelector("summary")?.focus();
      openedByHover = undefined;
    }
  }
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") dismiss(menu.contains(document.activeElement));
  });
  document.addEventListener("pointerdown", (event) => {
    if (!menu.contains(event.target as Node)) dismiss();
  });
  menu.addEventListener("focusout", (event) => {
    if (!menu.contains(event.relatedTarget as Node | null)) dismiss();
  });
  matchMedia("(min-width: 64rem)").addEventListener("change", () => dismiss(false, true));
  return (link: HTMLElement) => {
    const category = link.closest<HTMLDetailsElement>("[data-work-category]");
    if (category) choose(category, true, true);
  };
}
