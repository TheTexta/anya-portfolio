/** Framework-neutral, progressively enhanced film controls. Import player.css too. */
export type VideoControls = "overlay" | "below" | "none";
/** A real manifest level. The player owns the reserved "auto" ID. */
export type VideoQuality = { id: string; label: string };
export type VideoQualityHost = {
  setChoices(choices: readonly VideoQuality[], select: (id: string) => void): void;
};
export type VideoSourceAttachment = (video: HTMLVideoElement, url: string, quality: VideoQualityHost) => () => void;
export type VideoPlayerMeasurement =
  | Readonly<{ type: "first-frame"; durationMs: number; intent: "autoplay" | "play" | "external" }>
  | Readonly<{ type: "rebuffer"; durationMs: number }>
  | Readonly<{ type: "playback-error"; reason: "autoplay-denied" | "play-denied" | "play-failed" | "media-error" | "source-error" }>;
export type VideoPlayerOptions = {
  controls?: VideoControls;
  /** Fresh sources start muted and inline. Set false to leave playback to the host. */
  autoplay?: boolean;
  /** Optional streaming adapter. Its cleanup must cancel pending work and release the old source. */
  attachSource?: VideoSourceAttachment;
  /** Local, opt-in observation only; no IDs/URLs/raw errors, storage, or transmission. */
  onMeasurement?: (measurement: VideoPlayerMeasurement) => void | Promise<void>;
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
  volume: '<path d="m11 5-6 4H2v6h3l6 4ZM15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14"/>',
  muted: '<path d="m11 5-6 4H2v6h3l6 4ZM16 9l6 6M22 9l-6 6"/>',
  settings: '<path d="M10 3h4l.5 3 2 1.2L19.3 6l2 3.5L19 11v2l2.3 1.5-2 3.5-2.8-1.2-2 1.2-.5 3h-4l-.5-3-2-1.2L4.7 18l-2-3.5L5 13v-2L2.7 9.5l2-3.5 2.8 1.2 2-1.2Z"/><circle cx="12" cy="12" r="3"/>',
  fullscreen: '<path d="M9 3H3v6M15 3h6v6M21 15v6h-6M9 21H3v-6"/>',
  exit: '<path d="M3 9h6V3M21 9h-6V3M15 21v-6h6M9 21v-6H3"/>',
};

function paint(button: HTMLButtonElement, label: string, icon: keyof typeof icons) {
  if (button.getAttribute("aria-label") === label) return;
  button.setAttribute("aria-label", label);
  button.title = label;
  button.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.125" stroke-linejoin="miter">${icons[icon]}</svg>`;
}

function paintPlayback(button: HTMLButtonElement, playing: boolean) {
  const state = String(playing);
  if (button.dataset.playing === state) return;
  if (button.dataset.playing === undefined) {
    // Keep both halves mounted so CSS can reverse from the current interpolated shape.
    button.innerHTML = '<span class="video-player__play-glyph" aria-hidden="true"><span></span><span></span></span>';
  }
  button.dataset.playing = state;
  const label = playing ? "Pause video" : "Play video";
  button.setAttribute("aria-label", label);
  button.title = label;
}

function nativeSource(video: HTMLVideoElement, url: string) {
  video.src = url;
  return () => { video.pause(); video.removeAttribute("src"); video.load(); };
}

/** Observe compositor frames, never equate play()/playing with a presented frame. */
function measurePlayback(video: HTMLVideoElement, callback: NonNullable<VideoPlayerOptions["onMeasurement"]>) {
  const document = video.ownerDocument;
  const remove: (() => void)[] = [];
  let disposed = false, suspended = false, pageHidden = false, presented = false;
  let inPlay = !video.paused && !video.ended;
  let revision = 0, frameRevision = 0, frame: number | undefined;
  let startup: { started: number; intent: "autoplay" | "play" | "external" } | undefined;
  let buffering: number | undefined;
  const now = () => { try { return performance.now(); } catch { return NaN; } };
  const emit = (measurement: VideoPlayerMeasurement) => {
    try { void Promise.resolve(callback(measurement)).catch(() => {}); } catch { /* Never affect playback. */ }
  };
  const active = () => !disposed && !suspended && !pageHidden && !document.hidden && !video.paused && !video.ended && !video.seeking;
  function cancelFrame() {
    frameRevision++;
    try { if (frame !== undefined) video.cancelVideoFrameCallback(frame); } catch { /* Optional browser API. */ }
    frame = undefined;
  }
  function interrupt() {
    startup = undefined; buffering = undefined;
    cancelFrame();
  }
  function schedule() {
    if (!active() || frame !== undefined || (!startup && buffering === undefined && presented) ||
        typeof video.requestVideoFrameCallback !== "function") return;
    const request = ++frameRevision;
    try {
      frame = video.requestVideoFrameCallback(() => {
        if (request !== frameRevision) return;
        frame = undefined;
        if (!active()) return;
        const first = startup, stalled = buffering, end = now();
        startup = undefined; buffering = undefined; presented = true;
        const started = first?.started ?? stalled;
        if (started === undefined || !Number.isFinite(end - started) || end < started) return;
        if (first) emit({ type: "first-frame", durationMs: end - started, intent: first.intent });
        else emit({ type: "rebuffer", durationMs: end - started });
      });
    } catch { frame = undefined; /* No event-based approximation on unsupported browsers. */ }
  }
  function begin(intent: "autoplay" | "play" | "external") {
    if (disposed || suspended) return;
    if (!inPlay && !document.hidden && !pageHidden && !video.seeking) startup = { started: now(), intent };
    inPlay = true;
    schedule();
  }
  function fail(reason: Extract<VideoPlayerMeasurement, { type: "playback-error" }>["reason"]) {
    if (disposed || suspended) return;
    interrupt(); inPlay = false; revision++;
    emit({ type: "playback-error", reason });
  }
  function listen(target: EventTarget, name: string, handler: () => void) {
    target.addEventListener(name, handler);
    remove.push(() => target.removeEventListener(name, handler));
  }
  listen(video, "play", () => begin("external"));
  listen(video, "playing", schedule);
  listen(video, "waiting", () => {
    if (!active() || !presented || startup || buffering !== undefined) return;
    buffering = now(); schedule();
  });
  for (const name of ["pause", "ended", "emptied"]) listen(video, name, () => {
    interrupt(); inPlay = false; revision++;
  });
  listen(video, "seeking", () => { interrupt(); presented = false; });
  listen(video, "seeked", schedule);
  listen(video, "error", () => fail("media-error"));
  listen(video, "playback-unavailable", () => fail("source-error"));
  listen(document, "visibilitychange", () => { if (document.hidden) interrupt(); else schedule(); });
  if (document.defaultView) {
    listen(document.defaultView, "pagehide", () => { pageHidden = true; interrupt(); });
    listen(document.defaultView, "pageshow", () => { pageHidden = false; schedule(); });
  }
  schedule(); // An already-playing video has no known initial play-intent timestamp.
  return {
    playIntent(intent: "autoplay" | "play") {
      const request = ++revision;
      begin(intent);
      return (error: unknown) => {
        if (request !== revision) return;
        let denied = false;
        try { denied = !!error && typeof error === "object" && "name" in error && error.name === "NotAllowedError"; } catch { /* No raw error exposure. */ }
        fail(denied ? intent === "autoplay" ? "autoplay-denied" : "play-denied" : "play-failed");
      };
    },
    sourceChange() {
      suspended = true; interrupt(); presented = false; inPlay = false; revision++;
    },
    sourceAttached() { suspended = false; },
    dispose() {
      disposed = true; interrupt(); revision++;
      remove.forEach((off) => off());
    },
  };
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
  let settings: HTMLButtonElement | undefined;
  let settingsGroup: HTMLDivElement | undefined;
  let qualityMenu: HTMLDivElement | undefined;
  let qualityItems: HTMLButtonElement[] = [];
  let qualityChoices: readonly VideoQuality[] = [];
  let selectedQuality = "auto";
  let qualitySelect: ((id: string) => void) | undefined;
  let qualityRevision = 0;
  let mute: HTMLButtonElement | undefined;
  let fullscreen: HTMLButtonElement | undefined;
  let seek: HTMLInputElement | undefined;
  let time: HTMLSpanElement | undefined;
  let status: HTMLParagraphElement | undefined;
  const measurement = options.onMeasurement ? measurePlayback(video, options.onMeasurement) : undefined;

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
  function closeSettings(restoreFocus = false) {
    if (!qualityMenu || qualityMenu.hidden) return;
    qualityMenu.hidden = true;
    settings!.setAttribute("aria-expanded", "false");
    if (restoreFocus) (settings!.disabled ? play : settings)?.focus({ preventScroll: true });
  }
  function positionQualityMenu() {
    const view = document.defaultView;
    if (!view || !qualityMenu || qualityMenu.hidden || !row) return;
    const rect = row.getBoundingClientRect();
    const top = view.visualViewport?.offsetTop ?? 0;
    const bottom = top + (view.visualViewport?.height ?? view.innerHeight);
    const above = Math.max(0, rect.top - top - 8), below = Math.max(0, bottom - rect.bottom - 8);
    const opensBelow = !isFullscreen() && above < 88 && below > above;
    qualityMenu.dataset.side = opensBelow ? "below" : "above";
    qualityMenu.style.setProperty("--video-player-menu-space", `${Math.max(44, Math.floor(opensBelow ? below : above))}px`);
  }
  function openSettings(edge?: "first" | "last") {
    if (!qualityMenu || settings!.disabled) return;
    qualityMenu.hidden = false;
    settings!.setAttribute("aria-expanded", "true");
    positionQualityMenu();
    const index = edge === "first" ? 0 : edge === "last" ? qualityItems.length - 1 : qualityItems.findIndex((item) => item.dataset.qualityId === selectedQuality);
    // Allow the scrollable menu to reveal a checked option below its visible area.
    qualityItems[Math.max(0, index)]?.focus();
  }
  function renderQuality() {
    if (!qualityMenu) return;
    const focused = qualityMenu.contains(document.activeElement);
    settings!.disabled = !qualityChoices.length;
    if (settings!.disabled) closeSettings(focused);
    qualityMenu.replaceChildren();
    const revision = qualityRevision;
    qualityItems = [{ id: "auto", label: "Auto" }, ...qualityChoices].map((choice) => {
      const item = document.createElement("button");
      item.type = "button"; item.className = "video-player__quality-option";
      item.setAttribute("role", "menuitemradio");
      item.setAttribute("aria-checked", String(choice.id === selectedQuality));
      item.tabIndex = -1;
      item.dataset.qualityId = choice.id;
      item.textContent = choice.label;
      item.addEventListener("click", () => {
        if (disposed || revision !== qualityRevision || !qualitySelect) return;
        selectedQuality = choice.id;
        for (const option of qualityItems) option.setAttribute("aria-checked", String(option.dataset.qualityId === selectedQuality));
        qualitySelect(selectedQuality);
        if (!disposed && revision === qualityRevision) closeSettings(true);
      });
      qualityMenu!.append(item);
      return item;
    });
    if (focused && !qualityMenu.hidden) openSettings();
  }
  function sync() {
    if (disposed || !row) return;
    const duration = video.duration;
    const canSeek = Number.isFinite(duration) && duration > 0;
    const position = Math.max(0, Number.isFinite(video.currentTime) ? video.currentTime : 0);
    paintPlayback(play!, !video.paused && !video.ended);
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
  function attemptPlay(request = generation, intent: "autoplay" | "play" = "play") {
    if (disposed || request !== generation) return;
    const rejected = measurement?.playIntent(intent);
    // Browser play() is asynchronous; late rejection from an obsolete source is irrelevant.
    try {
      void video.play().catch((error: unknown) => {
        // A deliberate pause while play() is pending is not a playback failure.
        if (error instanceof DOMException && error.name === "AbortError" && video.paused) return;
        if (!disposed && request === generation) { notify("Playback could not start. Press Play to try again."); sync(); rejected?.(error); }
      });
    } catch (error) { if (!disposed && request === generation) { notify("Playback could not start. Press Play to try again."); rejected?.(error); } }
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
    const button = () => { const value = document.createElement("button"); value.type = "button"; value.className = "video-player__button"; return value; };
    play = button(); settings = button(); mute = button(); fullscreen = button();
    // Establish the real media state before insertion; enhancement itself must not animate.
    paintPlayback(play, !video.paused && !video.ended);
    settingsGroup = document.createElement("div"); settingsGroup.className = "video-player__settings";
    paint(settings, "Playback settings", "settings");
    settings.setAttribute("aria-haspopup", "menu");
    settings.setAttribute("aria-expanded", "false");
    qualityMenu = document.createElement("div"); qualityMenu.className = "video-player__quality-menu"; qualityMenu.hidden = true;
    qualityMenu.setAttribute("role", "menu"); qualityMenu.setAttribute("aria-label", "Video quality");
    settingsGroup.append(settings, qualityMenu);
    renderQuality();
    seek = document.createElement("input");
    seek.type = "range"; seek.min = "0"; seek.step = "0.1"; seek.className = "video-player__seek";
    seek.setAttribute("aria-label", "Seek through video");
    time = document.createElement("span"); time.className = "video-player__time"; time.setAttribute("aria-hidden", "true");
    status = document.createElement("p"); status.className = "video-player__status"; status.setAttribute("role", "status"); status.hidden = true;
    row.append(play, settingsGroup, mute, seek, time, fullscreen);
    element.append(row, status);
    on(play, "click", togglePlayback);
    on(settings, "click", () => { if (qualityMenu!.hidden) openSettings(); else closeSettings(true); });
    on(settings, "keydown", (event) => {
      const key = event as KeyboardEvent;
      if (!["ArrowDown", "ArrowUp"].includes(key.key) || settings!.disabled) return;
      key.preventDefault();
      openSettings(key.key === "ArrowDown" ? "first" : "last");
    });
    on(qualityMenu, "keydown", (event) => {
      const key = event as KeyboardEvent;
      if (key.key === "Tab") { closeSettings(true); return; }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(key.key)) return;
      key.preventDefault();
      const current = qualityItems.indexOf(document.activeElement as HTMLButtonElement);
      const index = key.key === "Home" ? 0 : key.key === "End" ? qualityItems.length - 1 : (current + (key.key === "ArrowDown" ? 1 : -1) + qualityItems.length) % qualityItems.length;
      qualityItems[index]?.focus();
    });
    on(document, "pointerdown", (event) => {
      if (!settingsGroup!.contains(event.target as Node)) closeSettings();
    }, true);
    on(document, "scroll", positionQualityMenu, true);
    if (document.defaultView) {
      on(document.defaultView, "resize", positionQualityMenu);
      if (document.defaultView.visualViewport) on(document.defaultView.visualViewport, "resize", positionQualityMenu);
    }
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
      const key = event as KeyboardEvent;
      if (key.key === "Escape" && !qualityMenu!.hidden) {
        event.preventDefault(); event.stopPropagation();
        closeSettings(true);
        return;
      }
      if (!leaveViewportFullscreen) return;
      if (key.key === "Escape") {
        event.preventDefault(); event.stopPropagation();
        leaveViewportFullscreen(); sync();
      } else if (key.key === "Tab") {
        const targets = [play!, settings!, mute!, seek!, fullscreen!].filter((target) => !target.hidden && !target.disabled);
        const boundary = key.shiftKey ? targets[0] : targets[targets.length - 1];
        if (document.activeElement !== boundary) return;
        // Restore inline DOM order before the browser performs its normal Tab navigation.
        fullscreenFocus = null;
        leaveViewportFullscreen(); sync();
        boundary?.focus({ preventScroll: true });
      }
    }, true);
    on(document, "focusin", (event) => {
      if (!settingsGroup!.contains(event.target as Node)) closeSettings();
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
    measurement?.sourceChange();
    qualityRevision++;
    if (!source.preserve) selectedQuality = "auto";
    qualityChoices = []; qualitySelect = undefined;
    renderQuality();
    if (restoreMetadata) video.removeEventListener("loadedmetadata", restoreMetadata);
    restoreMetadata = undefined;
    changingSource = true;
    releaseSource?.(); releaseSource = undefined;
    measurement?.sourceAttached();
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
    let attaching = true;
    let deferredSelection: (() => void) | undefined;
    try {
      releaseSource = (options.attachSource ?? nativeSource)(video, url, {
        setChoices(choices, select) {
          if (disposed || request !== generation) return;
          const revision = ++qualityRevision;
          // Auto is owned by the player; adapters supply only real manifest levels.
          qualityChoices = choices.filter((choice) => choice.id !== "auto");
          qualitySelect = select;
          if (!qualityChoices.some((choice) => choice.id === selectedQuality)) selectedQuality = "auto";
          renderQuality();
          const deliver = () => {
            if (!disposed && request === generation && revision === qualityRevision) select(selectedQuality);
          };
          // A selection may renew/dispose. Register this attachment's cleanup first.
          if (attaching) deferredSelection = deliver;
          else deliver();
        },
      });
      attaching = false;
      deferredSelection?.();
      // A lazy streaming adapter may wait for play before loading metadata.
      if (!disposed && request === generation && video.autoplay) attemptPlay(request, snapshot ? "play" : "autoplay");
    } catch {
      if (!disposed && request === generation) {
        notify("Video playback is unavailable. Try refreshing the film.");
        video.dispatchEvent(new CustomEvent("playback-unavailable", { bubbles: true }));
      }
    } finally {
      attaching = false;
      deferredSelection = undefined;
      if (request === generation) changingSource = false;
    }
    if (!disposed && request === generation) sync();
  }

  return {
    video, element, setSource,
    dispose() {
      if (disposed) return;
      disposed = true; generation++;
      measurement?.dispose();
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
