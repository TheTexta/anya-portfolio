import { motionDuration } from "./motion-duration";

export function initWorkRail(
  menu: HTMLElement,
  reduce: MediaQueryList,
  desktop: MediaQueryList,
  sheetToggle: HTMLElement,
) {
  const header = menu.closest("header")!;
  const details = menu.querySelector("details")!;
  const summary = details.querySelector("summary")!;
  const panel = details.querySelector<HTMLElement>("[data-fold-panel]")!;
  const hover = matchMedia("(hover: hover) and (pointer: fine)");
  type Disclosure = "closed" | "hover" | "pinned";
  let state: Disclosure = "closed";
  let transition: Animation | undefined;

  function reveal(next: Disclosure, instant = false) {
    const open = next !== "closed";
    const wasOpen = state !== "closed";
    state = next;
    if (!instant && open === wasOpen) return;
    const current = transition && getComputedStyle(header).getPropertyValue("--project-edge");
    transition?.cancel();
    transition = undefined;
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
    const closed = document.body.hasAttribute("data-opening") ? "var(--edge, 0px)" : `${top}px`;
    const full = `${top + panel.offsetHeight}px`;
    panel.style.setProperty("--fold-inset", `max(0px, 100% + ${top}px - var(--project-edge))`);
    const animation = header.animate({
      "--project-edge": [current || (open ? closed : full), open ? full : closed],
    }, {
      duration: motionDuration(header, open ? "normal" : "fast"),
      easing: "cubic-bezier(0.25, 0.55, 0.4, 1)", fill: "both",
    });
    transition = animation;
    void animation.finished.then(() => {
      if (transition !== animation) return;
      transition = undefined;
      finish();
      animation.cancel();
    }, () => { /* Interrupted by a reversal or a change in motion preference. */ });
  }

  reveal(details.open ? "pinned" : "closed", true);
  reduce.addEventListener("change", () => {
    if (reduce.matches && transition) reveal(state, true);
  });
  details.addEventListener("pointerenter", event => {
    if (hover.matches && event.pointerType !== "touch" && state === "closed") reveal("hover");
  });
  summary.addEventListener("click", event => {
    event.preventDefault();
    reveal(state === "pinned" ? "closed" : "pinned");
    summary.focus({ preventScroll: true });
  });
  menu.addEventListener("pointerleave", () => {
    if (state === "hover" && !menu.contains(document.activeElement)) reveal("closed");
  });
  panel.addEventListener("focusin", event => {
    if (transition && event.target instanceof Element && event.target.matches(":focus-visible")) reveal(state, true);
  });
  function dismiss() {
    if (state === "closed") return false;
    const returnFocus = menu.contains(document.activeElement);
    reveal("closed");
    if (returnFocus) summary.focus({ preventScroll: true });
    return true;
  }
  let pressingInside = false;
  document.addEventListener("pointerdown", event => {
    pressingInside = event.target instanceof Node && menu.contains(event.target);
    if (!pressingInside) reveal("closed");
  });
  for (const type of ["pointerup", "pointercancel", "keydown"]) {
    document.addEventListener(type, () => { pressingInside = false; });
  }
  menu.addEventListener("focusout", event => {
    // WebKit moves focus to the page between pointerdown and click on a link.
    if (pressingInside) return;
    if (!(event.relatedTarget instanceof Node) || !menu.contains(event.relatedTarget)) reveal("closed");
  });
  window.addEventListener("scroll", () => {
    if (state === "hover") dismiss();
  }, { passive: true });
  desktop.addEventListener("change", () => {
    const returnFocus = menu.contains(document.activeElement);
    reveal("closed", true);
    if (!desktop.matches && returnFocus) sheetToggle.focus({ preventScroll: true });
  });
  return { dismiss, restore: () => reveal("pinned", true) };
}
