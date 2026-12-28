import { createFilmPlayer } from "./video-playback";

export function mountProjectPlayback(videos: Iterable<HTMLVideoElement>) {
  const films = [...videos];
  if (!films.length) return;

  const opening = films.find(video => video.hasAttribute("data-opening-film"));
  const saveData = opening?.hasAttribute("data-save-data");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const connection = "connection" in navigator ? navigator.connection : undefined;
  const controller = new AbortController();
  const { signal } = controller;
  let active: HTMLVideoElement | undefined;
  let autoplay: "waiting" | "active" | "suspended" | "finished" = "waiting";
  let away = false;
  let muted = true;
  let volume = 1;

  function visible(video: HTMLVideoElement) {
    const { top, bottom, left, right } = video.getBoundingClientRect();
    return bottom > 0 && top < innerHeight && right > 0 && left < innerWidth;
  }

  function activate(video: HTMLVideoElement) {
    if (active !== video) active?.pause();
    active = video;
  }

  function sync() {
    const available = !away && !document.hidden;
    const allowsAutoplay = !motion.matches && !saveData &&
      !(connection && typeof connection === "object" && "saveData" in connection && connection.saveData);

    if (active && (!available || !visible(active) || (autoplay === "active" && !allowsAutoplay))) {
      if (autoplay === "active") autoplay = active.paused || active.ended ? "finished" : "suspended";
      active.pause();
      active = undefined;
    }
    if (!opening || active || !available || !allowsAutoplay || !visible(opening) ||
        (autoplay !== "waiting" && autoplay !== "suspended")) return;

    if (autoplay === "waiting") opening.muted = true;
    autoplay = "active";
    active = opening;
    void opening.play().catch(error => {
      // An interrupted source handoff is not an autoplay-policy denial.
      if (error instanceof DOMException && error.name === "NotAllowedError" && autoplay === "active") {
        autoplay = "finished";
        active = undefined;
      }
    });
  }

  const dispose = films.flatMap(video => {
    const stream = video.dataset.stream;
    if (!stream) return [];
    let attached = false;
    let failed = false;
    const player = createFilmPlayer(video, {
      controls: "below",
      cinematic: true,
      errorAnnouncement: "alert",
      autoplay: false,
      onRetry() {
        failed = false;
        // A media source replacement can discard the queued play event.
        autoplay = "finished";
        activate(video);
        player.setSource(stream, { preserve: true, resumePlayback: true });
        sync();
      },
    }, "project");
    // Keep a native source in the HTML for no-JS visitors. Enhanced films
    // only request their playlists on play, including with Save-Data.
    video.removeAttribute("src");
    video.load();

    video.addEventListener("play", () => {
      if (video.paused || video.ended) return;
      if (video !== opening || autoplay !== "active") autoplay = "finished";
      activate(video);
      sync();
      if (video.paused) return;
      if (!attached) {
        attached = true;
        player.setSource(stream);
        video.muted = muted;
        video.volume = volume;
      }
    }, { signal });
    function stop() {
      if (active !== video || (!video.paused && !video.ended)) return;
      active = undefined;
      if (autoplay === "active") autoplay = "finished";
    }
    video.addEventListener("pause", stop, { signal });
    video.addEventListener("ended", stop, { signal });
    video.addEventListener("playing", () => {
      if (active !== video) video.pause();
      else { failed = false; sync(); }
    }, { signal });
    video.addEventListener("volumechange", () => {
      muted = video.muted;
      volume = video.volume;
      for (const film of films) {
        if (film.muted !== muted) film.muted = muted;
        if (film.volume !== volume) film.volume = volume;
      }
    }, { signal });
    video.addEventListener("playback-unavailable", () => {
      if (failed) return;
      failed = true;
      video.pause();
      stop();
      player.showError();
    }, { signal });
    return [() => player.dispose()];
  });

  const observer = new IntersectionObserver(sync);
  films.forEach(video => observer.observe(video));
  document.addEventListener("visibilitychange", sync, { signal });
  motion.addEventListener("change", sync, { signal });
  if (connection instanceof EventTarget) connection.addEventListener("change", sync, { signal });
  window.addEventListener("pagehide", event => {
    away = true;
    sync();
    if (event.persisted) return;
    controller.abort();
    observer.disconnect();
    dispose.forEach(cleanup => cleanup());
  }, { signal });
  window.addEventListener("pageshow", () => { away = false; sync(); }, { signal });
  sync();
}
