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

// Several previews can be buffered, but only the selected one may play.
let releasePreview: (() => void) | undefined;

export function studyPreview(media: HTMLElement) {
  const image = media.querySelector("img")!;
  const panel = media.closest("article")!;
  const stream = media.dataset.stream;
  const edition = !!panel.closest("#selected-works");
  const fine = matchMedia("(any-hover: hover) and (any-pointer: fine)");
  const enabled = matchMedia("(min-width: 64rem) and (prefers-reduced-motion: no-preference)" +
    (edition ? ` and ${fine.media}` : ""));
  let visible = false;
  let pointed = false;
  let pending: number | undefined;
  let player: HTMLVideoElement | undefined;
  let detach: (() => void) | undefined;

  function stop() {
    player?.pause();
    detach?.();
    detach = undefined;
    player?.remove();
    player = undefined;
  }

  function suspend() {
    clearTimeout(pending);
    pending = undefined;
    // Supporting stories keep their opening segment even during a fast switch.
    if (!edition && player?.classList.contains("opacity-0")) stop();
    else player?.pause();
  }

  function release() {
    if (releasePreview === release) releasePreview = undefined;
    suspend();
  }

  function unavailable() {
    if (panel.classList.contains("study")) {
      panel.classList.remove("study", "lg:grid-cols-3");
      panel.classList.add("max-w-prose");
    }
    media.hidden = true;
    release();
    stop();
  }
  image.addEventListener("error", unavailable);
  if (image.complete && !image.naturalWidth) return unavailable();
  if (!stream) return;

  const cropped = !!image.style.aspectRatio;
  if (edition && panel.matches(":first-child")) releasePreview = release;
  const eligible = () => enabled.matches && !media.hidden && !document.hidden;
  const ownsPreview = () => releasePreview === release && visible && eligible() &&
    (edition || pointed || panel.contains(document.activeElement));
  const canLoad = () => edition ? eligible() : ownsPreview();

  const sync = async () => {
    if (!canLoad() || pending !== undefined) return;
    if (player) {
      if (ownsPreview() && player.paused && player.readyState >= HTMLMediaElement.HAVE_METADATA) {
        // A blocked or interrupted play can be retried on the next hover.
        void player.play().catch(() => {});
      }
      return;
    }
    const video = document.createElement("video");
    player = video;
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    // Native HLS controls its own preload budget. The MSE adapter buffers a segment.
    video.preload = edition ? "metadata" : "auto";
    if (media.dataset.start) video.dataset.start = media.dataset.start;
    if (media.dataset.cropUntil) video.dataset.cropUntil = media.dataset.cropUntil;
    video.style.objectPosition = image.style.objectPosition;
    video.setAttribute("aria-hidden", "true");
    video.className = "absolute inset-0 size-full bg-black object-cover opacity-0";
    // A stream can differ from its poster. Respect an explicit letterbox crop.
    if (edition && !cropped) video.style.objectFit = "contain";
    if (!edition && !cropped) video.addEventListener("resize", () => {
      if (player === video && video.videoWidth && video.videoHeight) {
        image.style.aspectRatio = `${video.videoWidth} / ${video.videoHeight}`;
      }
    });
    media.append(video);
    video.addEventListener(edition ? "loadedmetadata" : "loadeddata", () => {
      if (player === video) void sync();
    }, {once:true});
    video.addEventListener("playing", () => {
      if (player !== video || !ownsPreview()) return video.pause();
      // Never cover a paused frame with the poster again.
      video.classList.remove("opacity-0");
    });
    const fallback = () => { if (player === video) stop(); };
    video.addEventListener("playback-unavailable", fallback);
    try {
      const { attachVideoPlayback } = await import("../lib/video-playback");
      if (player !== video) return;
      if (!canLoad()) return stop();
      detach = attachVideoPlayback(video, stream, undefined, edition ? "preview" : "film");
    } catch { fallback(); }
  };

  function select() {
    if (!eligible()) return;
    if (releasePreview !== release) releasePreview?.();
    releasePreview = release;
    if (pending !== undefined) return;
    if (edition) return void sync();
    pending = window.setTimeout(() => {
      pending = undefined;
      void sync();
    }, 150);
  }
  function leave() {
    if (!edition && !pointed && !panel.contains(document.activeElement)) release();
  }
  panel.addEventListener("pointerenter", event => {
    if (event.pointerType === "touch" || !fine.matches) return;
    pointed = true;
    select();
  });
  panel.addEventListener("pointerleave", () => { pointed = false; leave(); });
  panel.addEventListener("focusin", () => {
    if (panel.querySelector(":focus-visible")) select();
  });
  panel.addEventListener("focusout", () => queueMicrotask(leave));
  new IntersectionObserver(([entry]) => {
    visible = !!entry?.isIntersecting;
    if (visible) void sync();
    else suspend();
  }).observe(media);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) suspend();
    else void sync();
  });
  window.addEventListener("pagehide", () => {
    if (edition) stop();
    else release();
  });
  enabled.addEventListener("change", () => {
    if (enabled.matches) void sync();
    else { suspend(); stop(); }
  });
  if (edition) {
    window.addEventListener("pageshow", event => { if (event.persisted) void sync(); });
    void sync();
  }
}
