export function videoTime(seconds: number): string {
  const whole = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor(whole / 60) % 60;
  const tail = `${minutes}:${String(whole % 60).padStart(2, "0")}`;
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}` : tail;
}

type TimelineOptions = {
  video: HTMLVideoElement;
  cinematic: boolean;
  allowKey: (key: KeyboardEvent) => boolean;
  seekTo: (value: number) => void;
  onPointerSeekChange: () => void;
};

export function createTimeline({ video, cinematic, allowKey, seekTo, onPointerSeekChange }: TimelineOptions) {
  const document = video.ownerDocument;
  const listeners = new AbortController();
  const { signal } = listeners;
  const container = document.createElement("div");
  container.className = "video-player__timeline";
  const range = document.createElement("input");
  range.type = "range"; range.min = "0"; range.step = "0.1"; range.className = "video-player__seek";
  range.setAttribute("aria-label", "Seek through video");
  const time = document.createElement("span");
  time.className = "video-player__time";
  time.setAttribute("aria-hidden", "true");
  const preview = document.createElement("span"), previous = document.createElement("span");
  const timestamp = cinematic ? document.createElement("span") : undefined;
  preview.className = "video-player__preview";
  previous.className = "video-player__previous";
  for (const marker of [preview, previous]) {
    marker.setAttribute("aria-hidden", "true");
    marker.hidden = true;
  }
  container.append(range, preview, previous);
  if (timestamp) {
    timestamp.className = "video-player__seek-time";
    timestamp.setAttribute("aria-hidden", "true");
    timestamp.hidden = true;
    container.append(timestamp);
  }
  let hoverX: number | undefined;
  let pointerSeek: { id: number; previousThumb: { value: number; center: number } | undefined } | undefined;

  function geometry() {
    const { left, width } = range.getBoundingClientRect();
    const padding = parseFloat(document.defaultView?.getComputedStyle(range).paddingLeft ?? "0");
    const inset = padding + 9 / 2;
    const travel = Math.max(0, width - 2 * inset);
    return { left, inset, travel, center: inset + travel * Number(range.value) / Number(range.max) };
  }
  function updatePreview() {
    if (hoverX === undefined) return;
    const { left, inset, travel, center } = geometry();
    const x = Math.max(inset, Math.min(hoverX - left, inset + travel));
    preview.hidden = Math.abs(x - center) < 9;
    preview.style.left = `${x}px`;
    if (timestamp) {
      timestamp.hidden = false;
      timestamp.style.setProperty("--video-player-preview-x", `${x}px`);
      timestamp.textContent = videoTime(travel ? (x - inset) / travel * Number(range.max) : 0);
    }
  }
  function hidePreview() {
    hoverX = undefined;
    preview.hidden = true;
    if (timestamp) timestamp.hidden = true;
  }
  function resetMarkers() {
    hidePreview();
    if (pointerSeek) pointerSeek.previousThumb = undefined;
    previous.hidden = true;
  }
  function endPointerSeek() {
    pointerSeek = undefined;
  }
  function reset() {
    endPointerSeek();
    resetMarkers();
  }
  for (const name of ["pointerenter", "pointermove"] as const) range.addEventListener(name, (pointer) => {
    if (range.disabled || pointer.pointerType === "touch" || pointer.buttons) return hidePreview();
    hoverX = pointer.clientX;
    updatePreview();
  }, { signal });
  range.addEventListener("pointerleave", hidePreview, { signal });
  range.addEventListener("pointerdown", (pointer) => {
    hidePreview();
    if (range.disabled || !pointer.isPrimary || pointer.button !== 0) return;
    previous.hidden = true;
    pointerSeek = {
      id: pointer.pointerId,
      previousThumb: { value: Number(range.value), center: geometry().center },
    };
    if (cinematic) onPointerSeekChange();
  }, { signal });
  for (const name of ["pointerup", "pointercancel"] as const) document.addEventListener(name, (pointer) => {
    if (pointerSeek?.id !== pointer.pointerId) return;
    endPointerSeek();
    if (cinematic) onPointerSeekChange();
  }, { capture: true, signal });
  range.addEventListener("pointercancel", hidePreview, { signal });
  range.addEventListener("input", () => {
    const value = Number(range.value);
    if (pointerSeek?.previousThumb && pointerSeek.previousThumb.value !== value) {
      previous.style.left = `${pointerSeek.previousThumb.center}px`;
      previous.hidden = false;
      pointerSeek.previousThumb = undefined;
    }
    seekTo(value);
  }, { signal });
  range.addEventListener("keydown", (key) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(key.key) || range.disabled) return;
    if (!allowKey(key)) return;
    key.preventDefault();
    const delta = key.key === "PageUp" ? 30 : key.key === "PageDown" ? -30 : ["ArrowLeft", "ArrowDown"].includes(key.key) ? -5 : 5;
    seekTo(key.key === "Home" ? 0 : key.key === "End" ? video.duration : video.currentTime + delta);
  }, { signal });

  return {
    container, range, time, reset, endPointerSeek,
    isPointerSeeking: () => pointerSeek !== undefined,
    sync(fullscreenChanged: boolean) {
      const duration = video.duration;
      const canSeek = Number.isFinite(duration) && duration > 0;
      const position = Math.max(0, Number.isFinite(video.currentTime) ? video.currentTime : 0);
      range.disabled = !canSeek;
      range.max = String(canSeek ? duration : 1);
      range.value = String(canSeek ? Math.min(position, duration) : 0);
      if (!canSeek || fullscreenChanged) resetMarkers();
      else updatePreview();
      range.setAttribute("aria-valuetext", `${videoTime(position)} of ${canSeek ? videoTime(duration) : "unknown duration"}`);
      time.textContent = `${videoTime(position)} / ${canSeek ? videoTime(duration) : "--:--"}`;
    },
    dispose() {
      listeners.abort();
      reset();
    },
  };
}
