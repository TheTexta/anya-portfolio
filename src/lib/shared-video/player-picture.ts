type CinematicPictureOptions = {
  video: HTMLVideoElement;
  center: HTMLButtonElement;
  playControl: HTMLButtonElement;
  togglePlayback: () => void;
  isReleasingSource: () => boolean;
  onActivity: () => void;
};

export function createCinematicPicture({
  video, center, playControl, togglePlayback, isReleasingSource, onActivity,
}: CinematicPictureOptions) {
  const document = video.ownerDocument;
  const listeners = new AbortController();
  const { signal } = listeners;
  const layer = document.createElement("div");
  layer.className = "video-player__picture-layer";
  const poster = document.createElement("img");
  poster.className = "video-player__poster";
  poster.alt = "";
  poster.setAttribute("aria-hidden", "true");
  const indicator = document.createElement("span");
  indicator.className = "video-player__loading";
  indicator.setAttribute("role", "status");
  indicator.hidden = true;
  center.className += " video-player__center-play";
  center.setAttribute("aria-label", "Play from poster");
  layer.append(poster, center, indicator);
  video.after(layer);
  center.addEventListener("click", togglePlayback, { signal });

  let presented = false, failed = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame: number | undefined;
  let frameRevision = 0;
  function sync() {
    poster.hidden = presented || !video.poster;
    const hidePlay = presented || failed || !video.paused || video.ended;
    if (hidePlay && document.activeElement === center) playControl.focus({ preventScroll: true });
    center.hidden = hidePlay;
  }
  function fitPoster() {
    const style = document.defaultView?.getComputedStyle(video);
    if (style?.objectFit) poster.style.objectFit = style.objectFit;
    if (style?.objectPosition) poster.style.objectPosition = style.objectPosition;
  }
  function stopLoading() {
    clearTimeout(timer);
    timer = undefined;
    indicator.hidden = true;
    indicator.textContent = "";
  }
  function cancelFrame() {
    frameRevision++;
    try { if (frame !== undefined) video.cancelVideoFrameCallback?.(frame); } catch { /* Optional browser API. */ }
    frame = undefined;
  }
  function showFrame() {
    presented = true;
    stopLoading();
    sync();
    onActivity();
  }
  function startLoading() {
    if (signal.aborted || isReleasingSource() || failed || video.paused || video.ended) return;
    sync();
    if (timer === undefined && indicator.hidden) {
      timer = setTimeout(() => {
        timer = undefined;
        if (signal.aborted || failed || video.paused || video.ended) return;
        indicator.hidden = false;
        indicator.textContent = presented ? "Buffering…" : "Loading…";
      }, 500);
    }
    if (!presented && frame === undefined && typeof video.requestVideoFrameCallback === "function") {
      const revision = ++frameRevision;
      try {
        frame = video.requestVideoFrameCallback(() => {
          if (revision !== frameRevision) return;
          frame = undefined;
          if (!failed && !video.paused) showFrame();
        });
      } catch { /* A playing event handles browsers without working frame callbacks. */ }
    }
    onActivity();
  }
  function stop() {
    stopLoading();
    cancelFrame();
    sync();
  }
  for (const name of ["play", "waiting", "seeking"]) video.addEventListener(name, startLoading, { signal });
  video.addEventListener("playing", () => {
    if (!video.paused && !isReleasingSource() && (presented || frame === undefined)) showFrame();
  }, { signal });
  video.addEventListener("seeked", () => {
    if (presented && video.readyState >= 3) stopLoading();
  }, { signal });
  for (const name of ["pause", "ended", "emptied"]) video.addEventListener(name, stop, { signal });
  return {
    center, fitPoster, startLoading, sync,
    hasPresented: () => presented,
    isLoading: () => timer !== undefined || !indicator.hidden,
    setFailed(value: boolean) {
      failed = value;
      if (failed) stop();
      else sync();
    },
    reset(preserve = false) {
      if (!preserve) presented = false;
      stop();
      if (video.poster) poster.src = video.poster;
      else poster.removeAttribute("src");
      fitPoster();
    },
    dispose() {
      listeners.abort();
      stop();
    },
  };
}
