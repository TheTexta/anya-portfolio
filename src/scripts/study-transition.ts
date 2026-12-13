function typeTitle(title: HTMLElement) {
  const node = title.firstChild;
  if (!node?.textContent || !CSS.highlights || typeof Highlight === "undefined" || !Intl.Segmenter) return;
  const segmenter = new Intl.Segmenter(undefined, {granularity:"grapheme"});
  const offsets = Array.from(segmenter.segment(node.textContent), s => s.index);
  const duration = Math.min(170, offsets.length * 10);
  const pending = new Range();
  pending.selectNodeContents(title);
  const highlight = CSS.highlights.get("study-pending") ?? new Highlight();
  highlight.add(pending);
  CSS.highlights.set("study-pending", highlight);
  const start = performance.now();
  let frame = requestAnimationFrame(tick);
  function tick(now: number) {
    const progress = Math.max(0, now - start) / duration;
    if (progress >= 1) return stop();
    pending.setStart(node!, offsets[Math.floor(progress * offsets.length)]!);
    frame = requestAnimationFrame(tick);
  }
  function stop() {
    cancelAnimationFrame(frame);
    highlight.delete(pending);
    if (!highlight.size) CSS.highlights.delete("study-pending");
  }
  return stop;
}

// A bell-shaped distribution concentrates most words around the centre.
function scatter() {
  const radius = Math.sqrt(-2 * Math.log(1 - Math.random()));
  return Math.max(-2, Math.min(2, radius * Math.cos(2 * Math.PI * Math.random())));
}

export function typeStudy(panel: HTMLElement) {
  const stopTitle = typeTitle(panel.querySelector("h2")!);
  const box = panel.querySelector<HTMLElement>(".summary")!;
  const copy = box.querySelector("span")!;
  const node = copy.firstChild;
  if (!node) return stopTitle;

  // Measure the finished lines first. Animate a temporary visual layer so
  // justification, the accessible text and the Read more link never move.
  const bounds = copy.getBoundingClientRect();
  const range = new Range();
  const words = Array.from(copy.textContent!.matchAll(/\S+/gu), match => {
    range.setStart(node, match.index);
    range.setEnd(node, match.index + match[0].length);
    return {text:match[0], rect:range.getBoundingClientRect()};
  });
  const first = words[0];
  if (!first || words.some(word => word.rect.height > first.rect.height + 2)) return stopTitle;

  const layer = document.createElement("span");
  layer.setAttribute("aria-hidden", "true");
  layer.className = "pointer-events-none absolute inset-x-0 top-0 bottom-5 overflow-clip text-left";
  const spread = Math.min(0.19, 0.09 + words.length / 1000);
  let last: Animation | undefined;
  let lastDelay = -1;
  for (const {text, rect} of words) {
    const word = document.createElement("span");
    const left = rect.left - bounds.left;
    const top = rect.top - first.rect.top;
    word.textContent = text;
    word.style.cssText = `position:absolute;white-space:nowrap;left:${left}px;top:${top}px`;
    layer.append(word);
    const x = (bounds.width - rect.width) * (0.5 + 0.19 * scatter()) - left;
    const y = (bounds.height - rect.height) * (0.5 + spread * scatter()) - top;
    const pile = `translate(${x}px, ${y}px) rotate(${scatter() * 7}deg) scale(.87)`;
    const delay = Math.floor(Math.random() * 4) * 30;
    const animation = word.animate([
      { transform: `translateY(-32px) ${pile}`, opacity: 0, easing: "ease-in" },
      { transform: pile, opacity: 0.8, offset: 0.18, easing: "cubic-bezier(.22,.75,.18,1)" },
      { transform: "none", opacity: 1 },
    ], {duration: 530, delay, fill: "backwards"});
    if (delay > lastDelay) {
      last = animation;
      lastDelay = delay;
    }
  }
  copy.style.opacity = "0";
  box.append(layer);
  last!.onfinish = stop;
  window.addEventListener("resize", stop, {once:true});
  function stop() {
    stopTitle?.();
    last!.onfinish = null;
    window.removeEventListener("resize", stop);
    layer.remove();
    copy.style.removeProperty("opacity");
  }
  return stop;
}

export function studyPreview(media: HTMLElement, active = true) {
  const image = media.querySelector("img")!;
  const toggle = media.querySelector("button");
  const stream = media.dataset.stream;
  const enabled = matchMedia("(min-width: 64rem) and (prefers-reduced-motion: no-preference)");
  let nearby = false, visible = false;
  let player: HTMLVideoElement | undefined;
  let detach: (() => void) | undefined;

  function stop() {
    detach?.();
    detach = undefined;
    player?.remove();
    player = undefined;
    if (toggle) toggle.hidden = true;
  }

  function unavailable() {
    const panel = media.closest("article")!;
    if (panel.classList.contains("study")) {
      panel.classList.remove("study", "lg:grid-cols-3");
      panel.classList.add("max-w-prose");
    }
    media.hidden = true;
    stop();
  }
  image.addEventListener("error", unavailable);
  if (image.complete && !image.naturalWidth) return unavailable();
  if (!toggle || !stream) return;

  const title = media.closest("article")!.querySelector("h2, h3")!.textContent;
  const cropped = !!image.style.aspectRatio;
  let paused = false;
  function setPaused(value: boolean) {
    paused = value;
    toggle!.dataset.playing = String(!paused);
    toggle!.setAttribute("aria-label", `${paused ? "Play" : "Pause"} preview of ${title}`);
  }

  function updatePlayback(video: HTMLVideoElement) {
    if (!active || !visible || paused || document.hidden) {
      video.pause();
    } else if (video.paused && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      void video.play().catch(error => {
        // Leaving the viewport can interrupt a pending play request.
        if (player === video && error.name !== "AbortError") setPaused(true);
      });
    }
  }

  const sync = async () => {
    if (!enabled.matches || media.hidden) return stop();
    // A scroll changes playback only. Keep the stream, decoded frame and playhead.
    if (player) return updatePlayback(player);
    if (!active || (!nearby && !visible) || document.hidden) return;
    const video = document.createElement("video");
    player = video;
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = "auto";
    if (media.dataset.start) video.dataset.start = media.dataset.start;
    if (media.dataset.cropUntil) video.dataset.cropUntil = media.dataset.cropUntil;
    video.style.objectPosition = image.style.objectPosition;
    video.setAttribute("aria-hidden", "true");
    video.className = "absolute inset-0 size-full bg-black object-cover opacity-0";
    // A stream can differ from its poster. Respect an explicit letterbox crop.
    if (!cropped) video.addEventListener("resize", () => {
      if (player === video && video.videoWidth && video.videoHeight) {
        image.style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`;
      }
    });
    media.append(video);
    video.addEventListener("loadeddata", () => {
      if (player !== video) return;
      toggle.hidden = !active;
      video.classList.toggle("opacity-0", !active);
      updatePlayback(video);
    }, {once:true});
    const fallback = () => { if (player === video) stop(); };
    video.addEventListener("playback-unavailable", fallback);
    try {
      const { attachVideoPlayback } = await import("../lib/video-playback");
      if (player !== video) return;
      detach = attachVideoPlayback(video, stream);
    } catch { fallback(); }
  };

  toggle.addEventListener("click", () => {
    if (!player) return;
    setPaused(!paused);
    updatePlayback(player);
  });
  // Buffer the opening frame before the mask enters the viewport.
  new IntersectionObserver(([entry]) => {
    nearby = !!entry?.isIntersecting;
    if (nearby) void sync();
  }, {rootMargin: "600px 0px"}).observe(media);
  new IntersectionObserver(([entry]) => {
    visible = !!entry?.isIntersecting;
    void sync();
  }).observe(media);
  document.addEventListener("visibilitychange", sync);
  enabled.addEventListener("change", sync);

  // In the front-page layout, inactive stories show their poster and keep
  // their playhead and any manual pause for the next visit.
  return (selected: boolean) => {
    if (active === selected) return;
    active = selected;
    if (player && (!active || player.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA)) {
      player.classList.toggle("opacity-0", !active);
      toggle.hidden = !active;
    }
    void sync();
  };
}
