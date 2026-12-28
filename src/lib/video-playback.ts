import { enhanceVideoPlayer, type VideoPlayerOptions, type VideoQuality, type VideoQualityHost } from "./shared-video/player";
import { parseVideoMaster, videoResolutionChoices } from "./video-quality";
import { localVideoDiagnostics } from "./video-diagnostics";
import "./shared-video/player.css";

type PlaybackState = { time: number; playing: boolean };
type NativeSwitch = { source: string; state: PlaybackState };
const interruptedSwitches = new WeakMap<HTMLVideoElement, NativeSwitch>();

function sourceIdentity(url: string, video: HTMLVideoElement) {
  const source = new URL(url, video.ownerDocument.baseURI);
  return `${source.origin}${source.pathname}`;
}

/** Prefer MSE for seamless quality switches; retain native-only Safari playback. */
export function attachVideoPlayback(
  video: HTMLVideoElement, url: string, quality?: VideoQualityHost, mode: "film" | "preview" | "project" = "film",
  resumeAt?: number,
): () => void {
  let disposed = false;
  let player: import("hls.js").default | undefined;
  let usingNative = false;
  let nativeUrl = url;
  let nativeRequest = 0;
  let restoreMetadata: (() => void) | undefined;
  let pending: PlaybackState | undefined;
  let expectedPauses = 0;
  let restoringMetadata = false;
  const source = sourceIdentity(url, video);
  const interrupted = interruptedSwitches.get(video);
  interruptedSwitches.delete(video);
  if (interrupted?.source === source) pending = interrupted.state;
  const controller = new AbortController();
  const cropUntil = Number(video.dataset.cropUntil);
  if (cropUntil > 0) {
    // Keep the player size stable when a film switches to full-frame credits.
    const updateCrop = () => {
      video.style.objectFit = video.currentTime >= cropUntil ? "contain" : "";
    };
    video.addEventListener("timeupdate", updateCrop, { signal: controller.signal });
    video.addEventListener("seeking", updateCrop, { signal: controller.signal });
    updateCrop();
  }
  const start = resumeAt ?? (Number(video.dataset.start) || 0);
  if (start > 0) {
    // Native HLS and automatic loops can return to the encoded black leader.
    const skipLeader = () => {
      if (video.currentTime < start - 0.01 && video.duration > start) video.currentTime = start;
    };
    video.addEventListener("loadedmetadata", skipLeader, { once: true, signal: controller.signal });
    if (video.loop) video.addEventListener("seeking", skipLeader, { signal: controller.signal });
  }
  const nativeSupported = !!video.canPlayType("application/vnd.apple.mpegurl");
  let manifestParsed = false;
  let loading = false;
  function startLoading() {
    if (!player || disposed || !manifestParsed || loading) return;
    loading = true;
    player.startLoad(start || -1);
  }
  const snapshot = (): PlaybackState => ({ time: video.currentTime, playing: !video.paused && !video.ended });
  function unavailable() {
    if (!disposed) video.dispatchEvent(new CustomEvent("playback-unavailable", { bubbles: true }));
  }
  function offer(choices: readonly VideoQuality[], select: (id: string) => void) {
    if (disposed || !quality || !choices.length) return;
    // UI failure is not a media failure. The host synchronously restores its
    // preferred selection (or Auto) before any first HLS fragment is requested.
    try { quality.setChoices(choices.map(({ id, label }) => ({ id, label })), id => { if (!disposed) select(id); }); }
    catch { /* Keep HLS playing even when optional controls cannot be rendered. */ }
  }
  function clearRestore() {
    if (restoreMetadata) video.removeEventListener("loadedmetadata", restoreMetadata);
    restoreMetadata = undefined;
  }
  function tryPlay(request: number) {
    if (disposed || request !== nativeRequest) return;
    try {
      void video.play().catch(() => {
        // Native source changes can abort earlier play requests. A late promise
        // must never pause, restart, or report an error on a replacement source.
      });
    } catch { /* A blocked resume leaves useful Play controls on the same video. */ }
  }
  function beforeMetadata() {
    // A host renewal may restore its own interim paused/time-zero snapshot in
    // this dispatch. The unfinished native switch has the authoritative intent.
    restoringMetadata = true;
    queueMicrotask(() => { restoringMetadata = false; });
  }
  function rememberPlay() { if (pending && !restoringMetadata) pending.playing = true; }
  function rememberPause() {
    if (restoringMetadata) return;
    if (expectedPauses) { expectedPauses--; return; }
    if (pending && video.paused) pending.playing = false;
  }
  function restorePending(request: number) {
    clearRestore();
    restoreMetadata = () => {
      if (disposed || request !== nativeRequest) return;
      restoreMetadata = undefined;
      expectedPauses = 0;
      const state = pending;
      pending = undefined;
      if (!state) return;
      // Clear a native poster at zero without undoing an authored opening seek.
      const pausedAtStart = !state.playing && video.poster && video.currentTime === 0;
      if (state.time > 0 || pausedAtStart) {
        try { video.currentTime = Number.isFinite(video.duration) ? Math.min(state.time, video.duration) : state.time; }
        catch { /* Some native streams are not seekable until their first frame. */ }
      }
      // Project playback already requested play at the handoff. A pause before
      // metadata arrives belongs to the current visibility or user intent.
      if (state.playing && (mode !== "project" || !video.paused)) tryPlay(request);
      else video.pause();
    };
    video.addEventListener("loadedmetadata", restoreMetadata, { once: true });
  }
  function restoreNative(target: string, state: PlaybackState) {
    const request = ++nativeRequest;
    pending = state;
    restorePending(request);
    // Disable element autoplay: changing quality on a paused film must not play.
    video.autoplay = false;
    if (!video.paused) expectedPauses++;
    nativeUrl = target;
    video.src = target;
    video.load();
    // The default playback start position also makes a synchronous private
    // refresh capture the intended time while native metadata is still loading.
    try { if (state.time > 0) video.currentTime = state.time; } catch { /* Restore at metadata instead. */ }
    if (state.playing) tryPlay(request);
  }
  async function nativeChoices() {
    if (!quality) return;
    try {
      const response = await fetch(url, {
        signal: controller.signal, credentials: "omit", cache: "no-store",
        redirect: "error", referrerPolicy: "no-referrer",
      });
      if (!response.ok || disposed) return;
      const variants = parseVideoMaster(await response.text(), response.url || url).filter(variant =>
        !variant.codecs || !!video.canPlayType(`video/mp4; codecs="${variant.codecs}"`));
      if (disposed) return;
      const choices = videoResolutionChoices(variants);
      const publish = () => {
        if (disposed) return;
        offer(choices, id => {
          const choice = choices.find(choice => choice.id === id);
          const target = id === "auto" ? url : choice ? variants[choice.index]!.url : undefined;
          if (target && target !== nativeUrl) restoreNative(target, pending ?? snapshot());
        });
      };
      // The player's own renewal metadata listener restores its playhead first.
      // Otherwise an early manifest response could snapshot time zero.
      if (video.readyState >= 1 && !pending) publish();
      else {
        const ready = () => { video.removeEventListener("loadedmetadata", ready); queueMicrotask(publish); };
        video.addEventListener("loadedmetadata", ready, { once: true });
        controller.signal.addEventListener("abort", () => video.removeEventListener("loadedmetadata", ready), { once: true });
      }
    } catch { /* CORS, expired metadata, or malformed menus must not break native HLS. */ }
  }
  function startNative(state = pending) {
    if (disposed || usingNative) return;
    if (!state && mode === "project") state = snapshot();
    usingNative = true;
    player?.destroy();
    player = undefined;
    video.addEventListener("play", rememberPlay);
    video.addEventListener("pause", rememberPause);
    if (state) restoreNative(url, state);
    else video.src = url;
    void nativeChoices();
  }
  video.addEventListener("error", unavailable);
  video.addEventListener("play", startLoading);
  video.addEventListener("loadedmetadata", beforeMetadata, true);
  void import("hls.js").then(({ default: Hls }) => {
    if (disposed) return;
    if (!Hls.isSupported()) return nativeSupported ? startNative() : unavailable();
    const preview = mode === "preview";
    player = new Hls({
      autoStartLoad: false, startLevel: -1, capLevelToPlayerSize: preview,
      // Skip the throwaway bandwidth probe. A one-second target pulls the
      // complete fragment containing the intended start, even after a black leader.
      ...(preview && { testBandwidth: false, abrEwmaDefaultEstimate: 2_000_000, maxMaxBufferLength: 1 }),
    });
    const hls = player;
    if (preview) {
      const updateBuffer = () => { hls.config.maxMaxBufferLength = video.paused ? 1 : 10; };
      video.addEventListener("play", updateBuffer, { signal: controller.signal });
      video.addEventListener("pause", updateBuffer, { signal: controller.signal });
    }
    hls.on(Hls.Events.ERROR, (_event, details) => {
      if (disposed || player !== hls || !details.fatal) return;
      if (nativeSupported) startNative(video.readyState >= 1 ? snapshot() : pending);
      else unavailable();
    });
    const choices = () => {
      if (disposed || player !== hls) return;
      const levels = videoResolutionChoices(hls.levels);
      offer(levels, id => {
        if (player !== hls) return;
        const choice = levels.find(choice => choice.id === id);
        if (id === "auto") {
          if (!hls.autoLevelEnabled) hls.nextLevel = -1;
        } else if (choice) {
          // A short or fully buffered film might never request a next fragment.
          // Replace buffered video at the same playhead for an explicit switch.
          if (video.readyState >= 1 && hls.currentLevel !== choice.index) hls.currentLevel = choice.index;
          else hls.nextLevel = choice.index;
        }
      });
    };
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      manifestParsed = true;
      choices();
      // A paused private refresh still needs metadata to restore its position.
      if (!disposed && player === hls && (video.autoplay || video.preload !== "none" || !video.paused)) startLoading();
    });
    hls.on(Hls.Events.LEVELS_UPDATED, choices);
    // A refreshed native fallback may recover on MSE this time. Preserve an
    // interrupted native switch's state in that case too.
    if (pending) restorePending(++nativeRequest);
    hls.loadSource(url);
    const handoff = mode === "project" && !video.paused;
    hls.attachMedia(video);
    if (handoff && video.paused) tryPlay(nativeRequest);
    if (!video.paused) startLoading();
  }).catch(() => {
    if (!disposed) {
      if (nativeSupported) startNative();
      else unavailable();
    }
  });
  return () => {
    if (disposed) return;
    disposed = true;
    if (pending) {
      const carry = { source, state: pending };
      interruptedSwitches.set(video, carry);
      // Only the immediate replacement attachment may inherit an unfinished
      // native switch; later mounts must not resurrect an abandoned playhead.
      queueMicrotask(() => { if (interruptedSwitches.get(video) === carry) interruptedSwitches.delete(video); });
    }
    controller.abort();
    clearRestore();
    video.removeEventListener("error", unavailable);
    video.removeEventListener("play", startLoading);
    video.removeEventListener("play", rememberPlay);
    video.removeEventListener("pause", rememberPause);
    video.removeEventListener("loadedmetadata", beforeMetadata, true);
    player?.destroy();
    video.pause();
    video.removeAttribute("src");
    video.load();
  };
}

/** One presentation prop; playback and fullscreen remain tied to the original video. */
export function createFilmPlayer(
  video: HTMLVideoElement, options: Omit<VideoPlayerOptions, "attachSource"> = {}, mode: "film" | "project" = "film",
) {
  let resumeAt: number | undefined;
  const header = video.hasAttribute("data-project-film") && video.ownerDocument.querySelector("body > header");
  const player = enhanceVideoPlayer(video, {
    ...(header && { qualityMenuTopInset: () => header.getBoundingClientRect().bottom }),
    ...options, onMeasurement: options.onMeasurement ?? localVideoDiagnostics(),
    attachSource: (video, url, quality) => attachVideoPlayback(video, url, quality, mode, resumeAt),
  });
  if (mode === "film" && !video.dataset.start) return player;
  return { ...player, setSource(url: string, source?: Parameters<typeof player.setSource>[1]) {
    if (!source?.preserve) resumeAt = undefined;
    else if (video.readyState >= 1 || video.currentTime > 0) resumeAt = video.currentTime;
    player.setSource(url, source);
  } };
}
