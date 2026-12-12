import { animate } from "motion/mini";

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

export function studyPreview(media: HTMLElement) {
  const image = media.querySelector("img")!;
  const toggle = media.querySelector("button");
  const stream = media.dataset.stream;
  const enabled = matchMedia("(min-width: 64rem) and (prefers-reduced-motion: no-preference)");
  let visible = false;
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
    panel.classList.remove("study", "lg:grid-cols-3");
    panel.classList.add("max-w-prose");
    media.hidden = true;
    stop();
  }
  image.addEventListener("error", unavailable);
  if (image.complete && !image.naturalWidth) return unavailable();
  if (!toggle || !stream) return;

  const title = media.closest("article")!.querySelector("h2")!.textContent;
  let paused = false;
  const sync = async () => {
    if (!visible || document.hidden || !enabled.matches || media.hidden) return stop();
    if (player) return;
    const video = document.createElement("video");
    player = video;
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.autoplay = !paused;
    video.preload = "none";
    video.setAttribute("aria-hidden", "true");
    video.className = "absolute inset-0 size-full object-cover opacity-0";
    media.append(video);
    video.addEventListener("playing", () => {
      if (player !== video) return;
      toggle.hidden = false;
      video.classList.remove("opacity-0");
      animate(video, {transform: ["translateX(100%)", "translateX(0%)"]},
        {duration: 0.62, ease: [0.22, 0.72, 0.18, 1]});
    }, {once:true});
    const fallback = () => { if (player === video) stop(); };
    video.addEventListener("playback-unavailable", fallback);
    try {
      const { attachVideoPlayback } = await import("../lib/video-playback");
      if (player !== video) return;
      toggle.hidden = !paused;
      detach = attachVideoPlayback(video, stream);
    } catch { fallback(); }
  };

  toggle.addEventListener("click", () => {
    if (!player) return;
    const video = player;
    paused = !paused;
    toggle.dataset.playing = String(!paused);
    toggle.setAttribute("aria-label", `${paused ? "Play" : "Pause"} preview of ${title}`);
    if (paused) video.pause();
    else void video.play().catch(() => { if (player === video) stop(); });
  });
  new IntersectionObserver(([entry]) => {
    visible = !!entry?.isIntersecting;
    void sync();
  }).observe(media);
  document.addEventListener("visibilitychange", sync);
  enabled.addEventListener("change", sync);
}
