export function initIntroduction() {
  const { body } = document;
  const header = document.querySelector("header")!;
  const intro = document.querySelector<HTMLElement>(".introduction")!;
  const track = intro.parentElement!;
  const print = intro.querySelector<HTMLElement>(".print")!;
  const art = print.querySelector<HTMLElement>(".artwork")!;
  const name = art.querySelector<HTMLElement>("#portfolio-name")!;
  // Use the wordmark's palette negative inside the sticky type. Drawing a
  // second copy on the scrolling canvas can leave a trailing glyph for a frame.
  header.style.setProperty("--inverse", getComputedStyle(name).backgroundImage);
  const bio = intro.querySelector<HTMLElement>(".biography")!;
  const enabled = matchMedia("(prefers-reduced-motion: no-preference) and (forced-colors: none)");
  const wordmark = matchMedia("(width >= 40rem)");
  let distance = 0, bottom = 0, gutter = 0;
  let headerHeight = 0, paperEnd = 0;
  let inkShift = 0;
  let sweepStart = 0, sweepDistance = 0;
  let last = -1;
  const [navigation] = performance.getEntriesByType("navigation");
  let settled = navigation instanceof PerformanceNavigationTiming &&
    navigation.type === "back_forward" && history.state?.introSettled === true;
  function rememberOpening() {
    if (body.hasAttribute("data-private-preview")) return;
    if (settled || history.state?.introSettled) {
      history.replaceState({ ...history.state, introSettled: settled }, "");
    }
  }

  function paint() {
    if (!distance || document.hidden) return;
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
    if (wordmark.matches) {
      const sweep = Math.min(1, Math.max(0, (y - sweepStart) / sweepDistance));
      art.style.setProperty("--name-sweep", String(sweep));
      print.style.clipPath = `inset(${edge}px ${inset}px ${inset}px round ${radius})`;
    } else {
      print.style.clipPath = `inset(0 ${inset}px round 0 0 ${radius} ${radius})`;
      shift += y * 0.25;
    }
    const scale = 1 + 0.12 * remaining;
    art.style.transform = `translateY(${shift}px) scale(${scale})`;
  }

  function measure() {
    bio.style.removeProperty("top");
    last = -1;
    const opening = enabled.matches && !settled;
    body.toggleAttribute("data-opening", opening);
    if (!opening) {
      distance = 0;
      print.style.removeProperty("clip-path");
      art.style.removeProperty("transform");
      art.style.removeProperty("--name-sweep");
      intro.style.removeProperty("--hold");
      header.style.removeProperty("--edge");
      return;
    }
    const {height, left} = intro.getBoundingClientRect();
    gutter = left;
    headerHeight = header.offsetHeight;
    // Hiding a phone's address bar mid-scroll must not recenter the text.
    const viewport = parseFloat(getComputedStyle(print).minHeight) || window.innerHeight;
    const textTop = Math.max(headerHeight + 32, (viewport + headerHeight - bio.offsetHeight) / 2);
    let top = headerHeight;
    distance = viewport * 0.55;
    if (wordmark.matches) {
      // Centre the glint as the last line clears the sticky bar.
      sweepDistance = viewport * 0.52;
      sweepStart = textTop + bio.offsetHeight - headerHeight - sweepDistance / 2;
      bottom = sweepStart + sweepDistance + viewport * 0.04;
      intro.style.setProperty("--hold", `${bottom}px`);
      inkShift = -viewport * 0.02;
    } else {
      intro.style.removeProperty("--hold");
      art.style.removeProperty("--name-sweep");
      const extra = Math.max(0, viewport - headerHeight - gutter - height);
      top += gutter + extra;
      body.style.setProperty("--frame-top", `${top}px`);
      body.style.setProperty("--extra", `${extra}px`);
      bottom = top + height;
      inkShift = 0;
    }
    // Clear the navigation before the first line of even a long biography reaches it.
    paperEnd = Math.min(distance * 0.88, textTop - headerHeight - 8);
    bio.style.top = `${textTop - top - bio.offsetTop}px`;
    paint();
  }

  function updatePreference() {
    const wasOpening = body.hasAttribute("data-opening");
    const headerBottom = header.getBoundingClientRect().bottom;
    if ((wasOpening && !enabled.matches) || track.getBoundingClientRect().bottom <= headerBottom) {
      settled = true;
      rememberOpening();
    }
    const readingBio = bio.getBoundingClientRect().bottom > headerBottom;
    const anchor = () => readingBio ? bio.getBoundingClientRect().top : track.getBoundingClientRect().bottom;
    const before = scrollY > 0 ? anchor() : undefined;
    measure();
    if (before !== undefined && wasOpening !== body.hasAttribute("data-opening")) {
      // The sticky artwork changes height. Keep the text after it in place.
      window.scrollBy({ top: anchor() - before, behavior: "instant" });
      paint();
    }
  }

  const observer = new ResizeObserver(measure);
  observer.observe(header);
  observer.observe(intro);
  observer.observe(bio);
  window.addEventListener("resize", measure);
  window.addEventListener("scroll", paint, {passive: true});
  window.addEventListener("pageshow", measure);
  window.addEventListener("hashchange", rememberOpening);
  document.addEventListener("visibilitychange", paint);
  enabled.addEventListener("change", updatePreference);
  rememberOpening();
  measure();
}
