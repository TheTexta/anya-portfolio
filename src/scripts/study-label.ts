export function initStudyLabel(header: HTMLElement, label: HTMLElement, realign: () => void) {
  const section = document.getElementById("case-studies");
  if (!section) return;
  const studies = [...section.querySelectorAll<HTMLElement>("article")];
  if (!studies.length) return;

  const desktop = matchMedia("(min-width: 64rem)");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const trigger = label.closest("summary")!;
  const original = label.textContent!;
  let outgoing: HTMLElement | undefined;
  let incoming: Animation | undefined;
  let halfGap = 0;

  function settle() {
    incoming?.cancel();
    incoming = undefined;
    outgoing?.remove();
    outgoing = undefined;
  }

  function update(animate: boolean) {
    // Split each gap between its neighbours so Projects never flashes between studies.
    const middle = (innerHeight + header.offsetHeight) / 2;
    const study = desktop.matches && studies.find(panel => {
      const { top, bottom } = panel.getBoundingClientRect();
      return top - halfGap <= middle && bottom + halfGap > middle;
    });
    const category = study && study.getAttribute("aria-label");
    const next = category || original;
    if (label.textContent === next) return;

    settle();
    const previous = label.cloneNode(true) as HTMLElement;
    label.textContent = next;
    label.toggleAttribute("data-category", !!category);
    if (category) trigger.setAttribute("aria-label", `${category}, ${original}`);
    else trigger.removeAttribute("aria-label");
    realign();
    if (!animate || !desktop.matches || reduced.matches) return;

    // Only the lettering turns. Keep the disclosure, focus and dropdown in place.
    outgoing = previous;
    previous.setAttribute("aria-hidden", "true");
    trigger.append(previous);
    const timing = { duration: 360, easing: "cubic-bezier(.22,.72,.2,1)" };
    previous.animate({
      transform: ["none", "perspective(240px) translateY(-32px) rotateX(80deg)"],
      opacity: [1, 0],
    }, { ...timing, fill: "forwards" });
    incoming = label.animate({
      transform: ["perspective(240px) translateY(32px) rotateX(-80deg)", "none"],
      opacity: [0, 1],
    }, timing);
    incoming.onfinish = settle;
  }

  const layout = () => {
    settle();
    halfGap = parseFloat(getComputedStyle(section).rowGap) / 2;
    update(false);
  };
  window.addEventListener("scroll", () => update(true), { passive: true });
  window.addEventListener("resize", layout);
  window.addEventListener("pageshow", layout);
  reduced.addEventListener("change", layout);
  new ResizeObserver(layout).observe(document.querySelector("main")!);
  layout();
}
