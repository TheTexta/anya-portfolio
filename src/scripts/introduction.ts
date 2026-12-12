export function initIntroduction() {
  const { body } = document;
  const header = document.querySelector("header")!;
  const intro = document.querySelector<HTMLElement>(".introduction")!;
  const print = intro.querySelector<HTMLElement>(".print")!;
  const art = print.querySelector<HTMLElement>(".artwork")!;
  const name = art.querySelector<HTMLElement>("#portfolio-name")!;
  // Use the wordmark's palette negative inside the sticky type. Drawing a
  // second copy on the scrolling canvas can leave a trailing glyph for a frame.
  header.style.setProperty("--inverse", getComputedStyle(name).backgroundImage);
  const bio = intro.querySelector<HTMLElement>(".biography")!;
  const enabled = matchMedia("(prefers-reduced-motion: no-preference) and (forced-colors: none)");
  const desktop = matchMedia("(min-width: 64rem)");
  let distance = 0, bottom = 0, gutter = 0;
  let headerHeight = 0, paperEnd = 0;
  let zoom = 1, inkShift = 0;
  let sweepStart = 0, sweepDistance = 0;
  let last = -1;

  function paint() {
    if (!distance) return;
    const y = Math.min(bottom, Math.max(0, scrollY));
    if (y === last) return;
    last = y;
    const remaining = Math.max(0, 1 - y / distance) ** 2;
    const paper = Math.min(1, Math.max(0, (y / paperEnd - 0.35) / 0.65));
    const edge = Math.round(paper * headerHeight);
    header.style.setProperty("--edge", `${edge}px`);
    const inset = gutter * (1 - remaining);
    const radius = `calc(var(--radius-media) * ${1 - remaining})`;
    let shift = inkShift * remaining;
    if (desktop.matches) {
      const sweep = Math.min(1, Math.max(0, (y - sweepStart) / sweepDistance));
      art.style.setProperty("--name-sweep", String(sweep));
      print.style.clipPath = `inset(${edge}px ${inset}px ${inset}px round ${radius})`;
    } else {
      print.style.clipPath = `inset(0 ${inset}px round 0 0 ${radius} ${radius})`;
      shift += y * 0.25;
    }
    const scale = 1 + (zoom - 1) * remaining;
    art.style.transform = `translateY(${shift}px) scale(${scale})`;
  }

  function measure() {
    bio.style.removeProperty("top");
    last = -1;
    body.toggleAttribute("data-opening", enabled.matches);
    if (!enabled.matches) {
      distance = 0;
      print.style.removeProperty("clip-path");
      art.style.removeProperty("transform");
      art.style.removeProperty("--name-sweep");
      intro.style.removeProperty("--hold");
      return;
    }
    const {width, height, left} = intro.getBoundingClientRect();
    gutter = left;
    headerHeight = header.offsetHeight;
    header.style.setProperty("--line-top", `${header.querySelector<HTMLElement>(".nav-underline")!.offsetTop}px`);
    // Hiding a phone's address bar mid-scroll must not recenter the text.
    const viewport = parseFloat(getComputedStyle(print).minHeight) || window.innerHeight;
    const textTop = Math.max(headerHeight + 32, (viewport + headerHeight - bio.offsetHeight) / 2);
    let top = headerHeight;
    if (desktop.matches) {
      // Leave a short stretch of plain marbled lettering on either side of the glint.
      sweepStart = textTop + bio.offsetHeight + viewport * 0.08;
      sweepDistance = viewport * 0.40;
      bottom = sweepStart + sweepDistance + viewport * 0.08;
      intro.style.setProperty("--hold", `${bottom}px`);
      distance = viewport * 0.55;
      inkShift = -viewport * 0.02;
      zoom = 1.12;
    } else {
      intro.style.removeProperty("--hold");
      art.style.removeProperty("--name-sweep");
      const extra = Math.max(0, viewport - headerHeight - gutter - height);
      top += gutter + extra;
      body.style.setProperty("--frame-top", `${top}px`);
      body.style.setProperty("--extra", `${extra}px`);
      bottom = top + height;
      distance = Math.max(3 * top, viewport * 0.55);
      const centre = top + height / 2;
      const inkCentre = Math.max(bottom * 0.48, centre - viewport * 0.12);
      inkShift = inkCentre - centre;
      zoom = Math.max((width + 2 * gutter) / width, 2 * Math.max(inkCentre, bottom - inkCentre) / height, 1.12);
    }
    // Clear the navigation before the first line of even a long biography reaches it.
    paperEnd = Math.min(distance * 0.88, textTop - headerHeight - 8);
    bio.style.top = `${textTop - top - bio.offsetTop}px`;
    paint();
  }

  const observer = new ResizeObserver(measure);
  observer.observe(intro);
  observer.observe(bio);
  window.addEventListener("resize", measure);
  window.addEventListener("scroll", paint, {passive: true});
  window.addEventListener("pageshow", measure);
  enabled.addEventListener("change", measure);
  measure();
}
