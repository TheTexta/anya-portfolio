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
    video.removeAttribute("src");
    video.load();
  };
}
