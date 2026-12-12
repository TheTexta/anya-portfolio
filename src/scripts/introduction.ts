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
  let distance = 0, bottom = 0, gutter = 0;
  let headerHeight = 0, paperEnd = 0;
  let zoom = 1, inkShift = 0;
  let nameCentre = 0, nameZoom = 1;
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
    // Let the print run behind the sticky edge: a scroll event can arrive one
    // frame after the browser has already moved the document.
    print.style.clipPath = `inset(0 ${inset}px round 0 0 ${inset}px ${inset}px)`;
    // The page moves one-to-one. Only the ink trails the text, right up to exit.
    const shift = inkShift * remaining + y * 0.25;
    const scale = 1 + (zoom - 1) * remaining;
    art.style.transform = `translateY(${shift}px) scale(${scale})`;
    // Express the page-anchored lettering in the moving print's coordinates.
    name.style.setProperty("--name-shift", `${(nameCentre - shift) / scale}px`);
    name.style.setProperty("--name-scale", String(nameZoom / scale));
  }

  function measure() {
    bio.style.removeProperty("top");
    last = -1;
    body.toggleAttribute("data-opening", enabled.matches);
    if (!enabled.matches) {
      distance = 0;
      print.style.removeProperty("clip-path");
      art.style.removeProperty("transform");
      name.style.removeProperty("--name-shift");
      name.style.removeProperty("--name-scale");
      return;
    }
    const {width, height, left} = intro.getBoundingClientRect();
    gutter = left;
    headerHeight = header.offsetHeight;
    header.style.setProperty("--line-top", `${header.querySelector<HTMLElement>(".nav-underline")!.offsetTop}px`);
    // Hiding a phone's address bar mid-scroll must not recenter the text.
    const viewport = parseFloat(getComputedStyle(print).minHeight) || window.innerHeight;
    const extra = Math.max(0, viewport - headerHeight - gutter - height);
    const top = headerHeight + gutter + extra;
    bottom = top + height;
    distance = Math.max(3 * top, viewport * 0.55);
    body.style.setProperty("--frame-top", `${top}px`);
    body.style.setProperty("--extra", `${extra}px`);

    // Zoom one stable WebGL surface rather than reallocating it on every scroll.
    const centre = top + height / 2;
    const inkCentre = Math.max(bottom * 0.48, centre - viewport * 0.12);
    inkShift = inkCentre - centre;
    zoom = Math.max((width + 2 * gutter) / width, 2 * Math.max(inkCentre, bottom - inkCentre) / height, 1.12);
    // Keep the opening's optical centre and cap the lettering on tall screens.
    nameZoom = Math.min(zoom, 1.2);
    nameCentre = viewport * 0.48 - centre;
    // Position once; the biography then scrolls with the document.
    const textTop = Math.max(headerHeight + 32, (viewport + headerHeight - bio.offsetHeight) / 2);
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
