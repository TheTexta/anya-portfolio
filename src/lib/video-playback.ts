import { enhanceVideoPlayer, type VideoPlayerOptions } from "./shared-video/player";
import "./shared-video/player.css";

/** Use native HLS when available; keep the streaming library off non-video pages. */
export function attachVideoPlayback(video: HTMLVideoElement, url: string): () => void {
  let disposed = false;
  let player: import("hls.js").default | undefined;
  const startLoading = () => player?.startLoad();
  function unavailable() {
    if (!disposed) video.dispatchEvent(new CustomEvent("playback-unavailable", { bubbles: true }));
  }
  video.addEventListener("error", unavailable);
  if (video.canPlayType("application/vnd.apple.mpegurl")) {
    video.src = url;
  } else {
    void import("hls.js").then(({ default: Hls }) => {
      if (disposed) return;
      if (!Hls.isSupported()) return unavailable();
      player = new Hls({ capLevelToPlayerSize: true, autoStartLoad: false });
      player.on(Hls.Events.ERROR, (_event, details) => { if (details.fatal) unavailable(); });
      // Autoplay needs media even before the first play event. A paused private
      // preview also needs metadata to restore its playhead after a URL renewal.
      player.on(Hls.Events.MANIFEST_PARSED, () => { if (video.autoplay || video.preload !== "none" || !video.paused) startLoading(); });
      player.loadSource(url);
      player.attachMedia(video);
      video.addEventListener("play", startLoading, { once: true });
      if (!video.paused) startLoading();
    }).catch(unavailable);
  }
  return () => {
    disposed = true;
    video.removeEventListener("error", unavailable);
    video.removeEventListener("play", startLoading);
    player?.destroy();
    video.pause();
    video.removeAttribute("src");
    video.load();
  };
}

/** One presentation prop; playback and fullscreen remain tied to the original video. */
export function createFilmPlayer(video: HTMLVideoElement, options: Omit<VideoPlayerOptions, "attachSource"> = {}) {
  return enhanceVideoPlayer(video, { ...options, attachSource: attachVideoPlayback });
}
