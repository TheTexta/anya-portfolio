/** Framework-neutral, progressively enhanced film controls. Import player.css too. */
export type VideoControls = "overlay" | "below" | "none";
export type VideoSourceAttachment = (video: HTMLVideoElement, url: string) => () => void;
export type VideoPlayerOptions = {
  controls?: VideoControls;
  /** Fresh sources start muted and inline. Set false to leave playback to the host. */
  autoplay?: boolean;
  /** Optional streaming adapter. Its cleanup must cancel pending work and release the old source. */
  attachSource?: VideoSourceAttachment;
};
export type VideoSourceOptions = { preserve?: boolean; poster?: string };

export function videoTime(seconds: number): string {
  const whole = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor(whole / 60) % 60;
  const tail = `${minutes}:${String(whole % 60).padStart(2, "0")}`;
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}` : tail;
}

const icons = {
  play: '<path d="m8 5 11 7-11 7Z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
  volume: '<path d="m11 5-6 4H2v6h3l6 4ZM15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14"/>',
  muted: '<path d="m11 5-6 4H2v6h3l6 4ZM16 9l6 6M22 9l-6 6"/>',
  fullscreen: '<path d="M9 3H3v6M15 3h6v6M21 15v6h-6M9 21H3v-6"/>',
  exit: '<path d="M3 9h6V3M21 9h-6V3M15 21v-6h6M9 21v-6H3"/>',
};

function paint(button: HTMLButtonElement, label: string, icon: keyof typeof icons) {
  if (button.getAttribute("aria-label") === label) return;
  button.setAttribute("aria-label", label);
  button.title = label;
  button.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="miter">${icons[icon]}</svg>`;
}

function nativeSource(video: HTMLVideoElement, url: string) {
  video.src = url;
  return () => { video.pause(); video.removeAttribute("src"); video.load(); };
}

/** The existing video remains the source of truth, including changes made by external controls. */
export function enhanceVideoPlayer(video: HTMLVideoElement, options: VideoPlayerOptions = {}) {
  const mode = options.controls ?? "overlay";
  const original = {
    controls: video.controls, autoplay: video.autoplay, playsInline: video.playsInline,
    tabindex: video.getAttribute("tabindex"), hidden: video.getAttribute("aria-hidden"),
  };
  const document = video.ownerDocument;
  const element = document.createElement("div");
  element.className = "video-player";
  element.dataset.controls = mode;
  video.before(element);
  element.append(video);
  const listeners: (() => void)[] = [];
  let disposed = false;
  let releaseSource: (() => void) | undefined;
  let restoreMetadata: (() => void) | undefined;
  let pending: { time: number; playing: boolean } | undefined;
  let generation = 0;
  let changingSource = false;
  let leaveViewportFullscreen: (() => void) | undefined;
  let fullscreenPending = false;
  let wasFullscreen = false;
  let fullscreenFocus: HTMLElement | null = null;
  let row: HTMLDivElement | undefined;
  let play: HTMLButtonElement | undefined;
  let mute: HTMLButtonElement | undefined;
  let fullscreen: HTMLButtonElement | undefined;
  let seek: HTMLInputElement | undefined;
  let time: HTMLSpanElement | undefined;
  let status: HTMLParagraphElement | undefined;

  function on(target: EventTarget, name: string, handler: EventListener, capture = false) {
    target.addEventListener(name, handler, capture);
    listeners.push(() => target.removeEventListener(name, handler, capture));
  }
  function isFullscreen() {
    return !!leaveViewportFullscreen || document.fullscreenElement === element;
  }
  function restoreFullscreenFocus() {
    const target = fullscreenFocus;
    fullscreenFocus = null;
    if (target?.isConnected) target.focus({ preventScroll: true });
  }
  function notify(text: string) {
    if (!status || disposed) return;
    status.textContent = text;
    status.hidden = !text;
  }
  function sync() {
    if (disposed || !row) return;
    const duration = video.duration;
    const canSeek = Number.isFinite(duration) && duration > 0;
    const position = Math.max(0, Number.isFinite(video.currentTime) ? video.currentTime : 0);
    paint(play!, video.paused || video.ended ? "Play video" : "Pause video", video.paused || video.ended ? "play" : "pause");
    const silent = video.muted || video.volume === 0;
    paint(mute!, silent ? "Unmute audio" : "Mute audio", silent ? "muted" : "volume");
    mute!.setAttribute("aria-pressed", String(silent));
    const full = isFullscreen();
    element.dataset.fullscreen = String(full);
    paint(fullscreen!, full ? "Exit fullscreen" : "Enter fullscreen", full ? "exit" : "fullscreen");
    fullscreen!.setAttribute("aria-pressed", String(full));
    seek!.disabled = !canSeek;
    seek!.max = String(canSeek ? duration : 1);
    seek!.value = String(canSeek ? Math.min(position, duration) : 0);
    seek!.setAttribute("aria-valuetext", `${videoTime(position)} of ${canSeek ? videoTime(duration) : "unknown duration"}`);
    time!.textContent = `${videoTime(position)} / ${canSeek ? videoTime(duration) : "--:--"}`;
    if (wasFullscreen && !full) restoreFullscreenFocus();
    wasFullscreen = full;
  }
  function attemptPlay(request = generation) {
    // Browser play() is asynchronous; late rejection from an obsolete source is irrelevant.
    try {
      void video.play().catch((error: unknown) => {
        // A deliberate pause while play() is pending is not a playback failure.
        if (error instanceof DOMException && error.name === "AbortError" && video.paused) return;
        if (!disposed && request === generation) { notify("Playback could not start. Press Play to try again."); sync(); }
      });
    } catch { if (!disposed && request === generation) notify("Playback could not start. Press Play to try again."); }
  }
  function togglePlayback() {
    notify("");
    if (video.paused || video.ended) {
      if (pending) pending.playing = true;
      attemptPlay();
    } else {
      if (pending) pending.playing = false;
      video.autoplay = false;
      video.pause();
    }
  }
  function seekTo(value: number) {
    if (!Number.isFinite(video.duration) || video.duration <= 0) return;
    try { video.currentTime = Math.max(0, Math.min(value, video.duration)); sync(); }
    catch { notify("Seeking is not available yet. Try again when the film has loaded."); }
  }
  async function toggleFullscreen() {
    if (disposed || fullscreenPending) return;
    fullscreenPending = true;
    notify("");
    try {
      if (leaveViewportFullscreen) {
        leaveViewportFullscreen();
        sync();
        return;
      }
      if (isFullscreen() && document.fullscreenElement) {
        try { await document.exitFullscreen(); } catch { notify("Fullscreen could not close. Press Escape to return."); }
        return;
      }
      fullscreenFocus = element.contains(document.activeElement) ? document.activeElement as HTMLElement : fullscreen ?? null;
      // Only wrapper fullscreen retains our controls. Never use video-only iPhone fullscreen.
      if (element.requestFullscreen && document.fullscreenEnabled !== false) {
        try {
          await element.requestFullscreen();
          if (disposed && document.fullscreenElement === element) void document.exitFullscreen().catch(() => {});
          sync();
          return;
        } catch { /* Use the same wrapper in a viewport-filling fallback. */ }
      }
      if (disposed) return;
      enterViewportFullscreen();
    } finally {
      fullscreenPending = false;
    }
  }
  function enterViewportFullscreen() {
    const view = document.defaultView;
    const body = document.body;
    if (!view || !body) { notify("Fullscreen is unavailable in this browser."); return; }
    const x = view.scrollX, y = view.scrollY;
    const placeholder = document.createComment("video-player fullscreen");
    const styles: (() => void)[] = [];
    function lock(target: HTMLElement, values: Record<string, string>) {
      for (const [key, value] of Object.entries(values)) {
        const previous = target.style.getPropertyValue(key), priority = target.style.getPropertyPriority(key);
        target.style.setProperty(key, value);
        styles.push(() => { if (previous) target.style.setProperty(key, previous, priority); else target.style.removeProperty(key); });
      }
    }
    element.before(placeholder);
    // Escape transformed/overflow-clipped host ancestors without replacing the media.
    body.append(element);
    element.dataset.fullscreenFallback = "true";
    lock(document.documentElement, { overflow: "hidden" });
    lock(body, { overflow: "hidden", position: "fixed", top: `${-y}px`, left: `${-x}px`, width: "100%" });
    leaveViewportFullscreen = () => {
      leaveViewportFullscreen = undefined;
      delete element.dataset.fullscreenFallback;
      placeholder.replaceWith(element);
      styles.reverse().forEach((restore) => restore());
      view.scrollTo(x, y);
    };
    sync();
    // Moving the wrapper can blur the focused button. Keep focus on visible controls.
    const target = fullscreenFocus && element.contains(fullscreenFocus) ? fullscreenFocus : fullscreen;
    target?.focus({ preventScroll: true });
  }

  // If the stylesheet did not arrive, leave useful native controls instead of unstyled chrome.
  const styled = document.defaultView?.getComputedStyle(element).getPropertyValue("--video-player-styled").trim() === "1";
  if (mode !== "none" && styled) {
    row = document.createElement("div"); row.className = "video-player__controls";
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", video.getAttribute("aria-label") ? `Video controls: ${video.getAttribute("aria-label")}` : "Video controls");
    const actions = document.createElement("div"); actions.className = "video-player__actions";
    const button = () => { const value = document.createElement("button"); value.type = "button"; value.className = "video-player__button"; actions.append(value); return value; };
    play = button(); mute = button(); fullscreen = button();
    seek = document.createElement("input");
    seek.type = "range"; seek.min = "0"; seek.step = "0.1"; seek.className = "video-player__seek";
    seek.setAttribute("aria-label", "Seek through video");
    time = document.createElement("span"); time.className = "video-player__time"; time.setAttribute("aria-hidden", "true");
    status = document.createElement("p"); status.className = "video-player__status"; status.setAttribute("role", "status"); status.hidden = true;
    row.append(actions, seek, time);
    element.append(row, status);
    on(play, "click", togglePlayback);
    on(mute, "click", () => { const silent = video.muted || video.volume === 0; video.muted = !silent; if (silent && video.volume === 0) video.volume = 1; sync(); });
    on(fullscreen, "click", () => { void toggleFullscreen(); });
    on(seek, "input", () => seekTo(Number(seek!.value)));
    on(seek, "keydown", (event) => {
      const key = event as KeyboardEvent;
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(key.key) || seek!.disabled) return;
      key.preventDefault();
      const delta = key.key === "PageUp" ? 30 : key.key === "PageDown" ? -30 : ["ArrowLeft", "ArrowDown"].includes(key.key) ? -5 : 5;
      seekTo(key.key === "Home" ? 0 : key.key === "End" ? video.duration : video.currentTime + delta);
    });
    for (const name of ["play", "pause", "ended", "volumechange", "timeupdate", "loadedmetadata", "durationchange", "emptied", "seeking", "seeked"]) on(video, name, sync);
    on(document, "fullscreenchange", sync);
    on(document, "keydown", (event) => {
      if (!leaveViewportFullscreen) return;
      const key = event as KeyboardEvent;
      if (key.key === "Escape") {
        event.preventDefault(); event.stopPropagation();
        leaveViewportFullscreen(); sync();
      } else if (key.key === "Tab") {
        const targets = [play!, mute!, fullscreen!, seek!].filter((target) => !target.hidden && !target.disabled);
        const boundary = key.shiftKey ? targets[0] : targets[targets.length - 1];
        if (document.activeElement !== boundary) return;
        // Restore inline DOM order before the browser performs its normal Tab navigation.
        fullscreenFocus = null;
        leaveViewportFullscreen(); sync();
        boundary?.focus({ preventScroll: true });
      }
    }, true);
    on(document, "focusin", (event) => {
      if (!leaveViewportFullscreen || element.contains(event.target as Node)) return;
      // Do not trap Tab in a simulated fullscreen surface or leave focus behind it.
      fullscreenFocus = null;
      leaveViewportFullscreen(); sync();
    });
    on(video, "playing", () => notify(""));
    video.controls = false;
    video.tabIndex = -1;
    sync();
  } else if (mode === "none") {
    video.controls = false;
    video.tabIndex = -1;
  } else {
    video.controls = true;
  }
  // A picture click never handles bubbled control clicks. Existing buttons provide keyboard access.
  on(video, "click", () => { if (!video.controls) togglePlayback(); });
  on(video, "play", () => { if (pending && !changingSource) pending.playing = true; });
  on(video, "pause", () => {
    if (changingSource || !video.paused) return;
    if (pending) pending.playing = false;
    video.autoplay = false;
  });

  function setSource(url: string, source: VideoSourceOptions = {}) {
    if (disposed) return;
    const snapshot = source.preserve ? pending ?? { time: video.currentTime, playing: !video.paused && !video.ended } : undefined;
    const audio = { muted: video.muted, volume: video.volume };
    const request = ++generation;
    if (restoreMetadata) video.removeEventListener("loadedmetadata", restoreMetadata);
    restoreMetadata = undefined;
    changingSource = true;
    releaseSource?.(); releaseSource = undefined;
    pending = snapshot;
    video.playsInline = true;
    video.muted = source.preserve ? audio.muted : true;
    video.volume = audio.volume;
    // Streaming adapters inspect this during attachment; a paused renewal must not auto-start.
    video.autoplay = snapshot ? snapshot.playing : options.autoplay !== false;
    if (source.poster !== undefined) video.poster = source.poster;
    notify("");
    restoreMetadata = () => {
      if (disposed || request !== generation) return;
      const state = pending;
      pending = undefined; restoreMetadata = undefined;
      if (!state) return;
      if (state.time > 0) seekTo(state.time);
      if (state.playing) attemptPlay(request);
      else video.pause();
      sync();
    };
    video.addEventListener("loadedmetadata", restoreMetadata, { once: true });
    try {
      releaseSource = (options.attachSource ?? nativeSource)(video, url);
      // A lazy streaming adapter may wait for play before loading metadata.
      if (video.autoplay) attemptPlay(request);
    } catch {
      notify("Video playback is unavailable. Try refreshing the film.");
      video.dispatchEvent(new CustomEvent("playback-unavailable", { bubbles: true }));
    } finally {
      changingSource = false;
    }
    sync();
  }

  return {
    video, element, setSource,
    dispose() {
      if (disposed) return;
      disposed = true; generation++;
      const focusedInside = element.contains(document.activeElement);
      listeners.forEach((remove) => remove());
      if (restoreMetadata) video.removeEventListener("loadedmetadata", restoreMetadata);
      releaseSource?.();
      video.pause();
      leaveViewportFullscreen?.();
      fullscreenFocus = null;
      if (document.fullscreenElement === element) void document.exitFullscreen().catch(() => {});
      video.controls = original.controls;
      video.autoplay = original.autoplay;
      video.playsInline = original.playsInline;
      if (original.tabindex === null) video.removeAttribute("tabindex");
      else video.setAttribute("tabindex", original.tabindex);
      if (original.hidden === null) video.removeAttribute("aria-hidden");
      else video.setAttribute("aria-hidden", original.hidden);
      element.replaceWith(video);
      if (focusedInside) video.focus({ preventScroll: true });
    },
  };
}
