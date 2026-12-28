// Several previews can be buffered, but only the selected one may play.
let releasePreview: (() => void) | undefined;

export function studyPreview(media: HTMLElement) {
  const image = media.querySelector("img")!;
  const panel = media.closest("article")!;
  const section = panel.closest("#selected-works");
  if (!section) return;
  const lead = panel.matches(":first-child");
  const connection = "connection" in navigator ? navigator.connection : undefined;
  const enabled = matchMedia("(min-width: 64rem) and (prefers-reduced-motion: no-preference) and (any-hover: hover) and (any-pointer: fine)");
  let nearSection = false;
  let visible = false;
  let away = false;
  let touched = false;
  let deliberateInput = false;
  let player: HTMLVideoElement | undefined;
  let detach: (() => void) | undefined;

  function stop() {
    player?.pause();
    detach?.();
    detach = undefined;
    player?.remove();
    player = undefined;
  }

  function release() {
    if (releasePreview === release) releasePreview = undefined;
    player?.pause();
  }

  function unavailable() {
    release();
    stop();
    const fallback = image.dataset.fallbackSrc;
    if (fallback) {
      delete media.dataset.stream;
      delete image.dataset.fallbackSrc;
      image.style.removeProperty("aspect-ratio");
      image.style.removeProperty("object-position");
      image.alt = image.dataset.fallbackAlt ?? "";
      if (image.dataset.fallbackWidth && image.dataset.fallbackHeight) {
        image.width = Number(image.dataset.fallbackWidth);
        image.height = Number(image.dataset.fallbackHeight);
      } else {
        image.removeAttribute("width");
        image.removeAttribute("height");
      }
      image.src = fallback;
      return;
    }
    media.hidden = true;
  }
  image.addEventListener("error", unavailable);
  if (image.complete && !image.naturalWidth) return unavailable();
  if (!media.dataset.stream || typeof IntersectionObserver === "undefined") return;

  const cropped = !!image.style.aspectRatio;
  if (lead) releasePreview = release;
  const needsInput = () => (touched || navigator.maxTouchPoints > 0) && !deliberateInput;
  const allowed = () => enabled.matches && !needsInput() &&
    !(connection && typeof connection === "object" && "saveData" in connection && connection.saveData === true);
  const eligible = () => allowed() && !!media.dataset.stream && !media.hidden && !document.hidden && !away;
  const ownsPreview = () => releasePreview === release && visible && eligible();
  const canLoad = () => nearSection && eligible();

  const sync = async () => {
    const stream = media.dataset.stream;
    if (!stream || !canLoad()) return;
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
    video.preload = "metadata";
    if (media.dataset.start) video.dataset.start = media.dataset.start;
    if (media.dataset.cropUntil) video.dataset.cropUntil = media.dataset.cropUntil;
    video.style.objectPosition = image.style.objectPosition;
    video.setAttribute("aria-hidden", "true");
    video.className = "absolute inset-0 size-full bg-black object-cover opacity-0";
    // A stream can differ from its poster. Respect an explicit letterbox crop.
    if (!cropped) video.style.objectFit = "contain";
    media.append(video);
    video.addEventListener("loadedmetadata", () => {
      if (player === video) void sync();
    }, {once:true});
    video.addEventListener("playing", () => {
      if (player !== video || !ownsPreview()) return video.pause();
      // Never cover a paused frame with the poster again.
      video.classList.remove("opacity-0");
    });
    const fallback = () => {
      if (player !== video) return;
      delete media.dataset.stream;
      release();
      stop();
    };
    video.addEventListener("playback-unavailable", fallback);
    try {
      const { attachVideoPlayback } = await import("../lib/video-playback");
      if (player !== video) return;
      if (!canLoad()) return stop();
      detach = attachVideoPlayback(video, stream, undefined, "preview");
    } catch { fallback(); }
  };

  function select() {
    if (!eligible()) return;
    if (releasePreview !== release) releasePreview?.();
    releasePreview = release;
    void sync();
  }
  panel.addEventListener("pointerenter", event => {
    if (event.pointerType !== "touch") select();
  });
  panel.addEventListener("focusin", () => {
    if (panel.querySelector(":focus-visible")) select();
  });
  window.addEventListener("pointermove", event => {
    if (event.pointerType !== "mouse" || !needsInput()) return;
    deliberateInput = true;
    // The boundary's pointerenter preceded this first mouse move.
    if (event.target instanceof Node && panel.contains(event.target)) select();
    else void sync();
  }, { passive: true });
  window.addEventListener("keydown", () => {
    if (!needsInput()) return;
    deliberateInput = true;
    if (panel.querySelector(":focus-visible")) select();
    else void sync();
  }, { capture: true });
  window.addEventListener("pointerdown", event => {
    if (event.pointerType !== "touch") return;
    touched = true;
    deliberateInput = false;
    if (lead) {
      releasePreview?.();
      releasePreview = release;
    }
    stop();
  }, { capture: true, passive: true });
  new IntersectionObserver(([entry]) => {
    visible = !!entry?.isIntersecting;
    if (visible) void sync();
    else player?.pause();
  }).observe(media);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) player?.pause();
    else void sync();
  });
  window.addEventListener("pagehide", event => {
    away = true;
    if (event.persisted) player?.pause();
    else stop();
  });
  function updatePolicy() {
    if (allowed()) void sync();
    else stop();
  }
  enabled.addEventListener("change", updatePolicy);
  if (connection instanceof EventTarget) connection.addEventListener("change", updatePolicy);
  // Give the lead a head start, without waiting on its network response.
  const approach = new IntersectionObserver(([entry]) => {
    nearSection = !!entry?.isIntersecting;
    if (nearSection) void sync();
  }, {rootMargin: lead ? "320px 0px" : "120px 0px"});
  approach.observe(section);
  window.addEventListener("pageshow", event => {
    away = false;
    if (event.persisted) void sync();
  });
}
