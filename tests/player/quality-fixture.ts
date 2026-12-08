// Browser-only deterministic adapter fixture. No real media or private service.
export const fixture = {
  native: false,
  players: [] as QualityHls[],
  levels: [
    { width: 640, height: 360, bitrate: 800_000 },
    { width: 1280, height: 720, bitrate: 2_500_000 },
    { width: 1920, height: 1080, bitrate: 5_000_000 },
    { width: 1920, height: 1080, bitrate: 6_000_000 },
  ],
};

export default class QualityHls {
  static Events = { ERROR: "error", MANIFEST_PARSED: "manifest", LEVELS_UPDATED: "levels" };
  static isSupported() { return !fixture.native; }
  levels = fixture.levels;
  nextLevel = -1;
  get autoLevelEnabled() { return this.nextLevel === -1; }
  get currentLevel() { return this.nextLevel; }
  set currentLevel(index: number) { this.nextLevel = index; }
  starts: number[] = [];
  destroyed = false;
  url = "";
  handlers = new Map<string, ((...args: unknown[]) => void)[]>();
  constructor(public config: Record<string, unknown>) { fixture.players.push(this); }
  on(name: string, handler: (...args: unknown[]) => void) { this.handlers.set(name, [...(this.handlers.get(name) ?? []), handler]); }
  emit(name: string, data?: unknown) { for (const handler of this.handlers.get(name) ?? []) handler(name, data); }
  loadSource(url: string) { this.url = url; }
  attachMedia() { queueMicrotask(() => this.emit(QualityHls.Events.MANIFEST_PARSED)); }
  startLoad() { this.starts.push(this.nextLevel); }
  destroy() { this.destroyed = true; }
}

export function fakeVideo() {
  const video = document.createElement("video");
  const state = {
    time: 12, paused: true, ready: 1, holdMetadata: false, rejectEarlySeek: false,
    urls: [] as string[], plays: 0, loads: 0, failures: 0,
  };
  let src = "";
  const metadata = () => { state.ready = 1; video.dispatchEvent(new Event("loadedmetadata")); };
  Object.defineProperties(video, {
    paused: { get: () => state.paused },
    ended: { get: () => false },
    duration: { get: () => 60 },
    readyState: { get: () => state.ready },
    currentTime: {
      get: () => state.time,
      set: (value: number) => {
        if (!state.ready && state.rejectEarlySeek) throw new DOMException("No metadata", "InvalidStateError");
        state.time = value;
      },
    },
    src: {
      get: () => src,
      set: (value: string) => {
        src = value; state.urls.push(value); state.ready = 0; state.time = 0;
        if (!state.paused) { state.paused = true; queueMicrotask(() => video.dispatchEvent(new Event("pause"))); }
        if (!state.holdMetadata) queueMicrotask(metadata);
      },
    },
  });
  video.load = () => { state.loads++; };
  video.play = () => {
    state.plays++; state.paused = false; video.dispatchEvent(new Event("play"));
    return Promise.resolve();
  };
  video.pause = () => {
    if (state.paused) return;
    state.paused = true; video.dispatchEvent(new Event("pause"));
  };
  video.canPlayType = () => fixture.native ? "probably" : "";
  video.addEventListener("playback-unavailable", () => { state.failures++; });
  video.preload = "metadata"; video.muted = false; video.volume = .35;
  document.body.append(video);
  return { video, state, metadata };
}
