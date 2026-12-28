import { message, requestPublishing } from "./publishing-api";
import { localVideoDiagnostics } from "../lib/video-diagnostics";
import { fingerprintVideo, processingLabel, sameVideoFile, transferVideo, videoAvailability, videoFileIdentity as identity,
  type MultipartVideoState, type VideoFileIdentity as FileIdentity, type VideoProcessingProgress } from "../lib/shared-video/upload";
export { fingerprintVideo, sameVideoFile } from "../lib/shared-video/upload";
export type VideoState = MultipartVideoState & { retryable?: boolean };
type VideoUpdate = Pick<VideoState, "id" | "status" | "playbackUrl" | "posterUrl" | "previewReady">;
type VideoPreview = { playbackUrl: string; posterUrl?: string; expiresAt?: string | number };

/** Normalize browser MIME aliases without changing the original's recovery identity. */
export function videoContentType(file: Pick<File, "name" | "type">, allowed: readonly string[]): string | undefined {
  const types: Record<string, string> = {
    mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm", mkv: "video/x-matroska",
  };
  const aliases: Record<string, string> = {
    "video/x-m4v": "video/mp4", "video/m4v": "video/mp4", "video/x-quicktime": "video/quicktime",
    "video/mov": "video/quicktime", "video/mkv": "video/x-matroska",
  };
  const reported = file.type.toLowerCase();
  const generic = !reported || reported === "application/octet-stream" || reported === "binary/octet-stream";
  const canonical = generic ? types[file.name.split(".").at(-1)?.toLowerCase() || ""] : aliases[reported] || reported;
  return canonical && allowed.includes(canonical) ? canonical : undefined;
}

interface VideoProgress {
  id: string;
  postId: string;
  status: VideoState["status"];
  progress?: number;
  transferLabel?: string;
  processing?: VideoProcessingProgress;
  error?: string;
  retryable?: boolean;
}
interface OriginalUpload extends VideoProgress {
  file: FileIdentity;
  pendingAttachment?: boolean;
  pendingCreation?: boolean;
  detached?: boolean;
  fingerprint?: string;
  idempotencyKey?: string;
  contentType?: string;
}
type VideoJob = OriginalUpload | (VideoProgress & { file: null });

function hasOriginal(job: VideoJob): job is OriginalUpload {
  return job.file !== null;
}

export class VideoUploads {
  private jobs: VideoJob[] = [];
  private active = new Set<string>();
  private preparing = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private closed = false;
  private storageKey: string;
  private progressRows = new Map<string, HTMLElement>();
  private transfers = new Map<string, AbortController>();
  private checks = new WeakMap<VideoJob, object>();
  private previewPhases = new Map<string, "limited" | "full">();
  private earlyPreviews = new Set<string>();

  constructor(
    private postId: string,
    private list: HTMLElement,
    private onVideo: (state: VideoUpdate) => void,
    private onAttach: (id: string) => void,
    private onRemove: (id: string) => void,
    private onReselect: (id?: string) => void,
    private onChange: () => void,
  ) {
    this.storageKey = `anya:publishing:videos:${postId}`;
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(this.storageKey) || "[]");
      if (Array.isArray(stored)) this.jobs = stored.filter((value): value is OriginalUpload =>
        value?.postId === postId && typeof value.id === "string" && typeof value.file?.name === "string"
        && Number.isFinite(value.file?.size) && value.file.size > 0).map((job) => ({ ...job, error: undefined }));
    } catch { /* Uploads also work when browser storage is unavailable. */ }
  }

  get uploading() { return this.preparing > 0 || this.active.size > 0; }
  get recovered() {
    return this.jobs.filter(hasOriginal)
      .filter(job => job.pendingAttachment && !job.pendingCreation && !job.detached)
      .map(job => ({ id: job.id, status: job.status }));
  }
  state(id: string) { return this.jobs.find((job) => job.id === id)?.status; }
  hasEarlyPreview(id: string) { return this.earlyPreviews.has(id); }
  draftSaved(ids: ReadonlySet<string>) {
    for (const job of this.jobs) if (hasOriginal(job) && ids.has(job.id)) job.pendingAttachment = false;
    this.persist();
  }
  detach(id: string) {
    const job = this.jobs.find((item) => item.id === id);
    if (!job) return;
    this.checks.delete(job);
    this.previewPhases.delete(id); this.earlyPreviews.delete(id);
    if (hasOriginal(job)) { job.detached = true; job.pendingAttachment = false; }
    else this.jobs = this.jobs.filter(item => item !== job);
    this.persist(); this.render();
  }

  async refresh(onlyId?: string) {
    if (this.closed) return;
    this.render();
    await Promise.allSettled(this.jobs.map(async (job) => {
      if (hasOriginal(job) && (job.pendingCreation || job.detached)) return;
      if (this.active.has(job.id) || (onlyId && job.id !== onlyId)) return;
      const check = {};
      this.checks.set(job, check);
      const current = () => !this.closed && this.checks.get(job) === check;
      try {
        const state = await requestPublishing<VideoState>(`/videos/${encodeURIComponent(job.id)}`);
        if (!current()) return;
        job.status = state.status; job.processing = state.progress;
        job.error = state.error; job.retryable = state.retryable;
        const size = job.file?.size ?? state.size;
        if (state.status === "uploading" && state.partSize && state.parts && size) {
          const partSize = state.partSize;
          const confirmed = state.parts.reduce((sum, { partNumber }) =>
            sum + Math.max(0, Math.min(partSize, size - (partNumber - 1) * partSize)), 0);
          job.progress = Math.min(100, Math.round(100 * confirmed / size));
        }
        await this.notifyVideo(state, current);
      } catch (error) { if (current()) job.error = message(error); }
    }));
    if (!this.closed) { this.persist(); this.render(); this.schedule(); this.onChange(); }
  }

  track(id: string) {
    const existing = this.jobs.find(job => job.id === id);
    if (existing) {
      if (hasOriginal(existing)) existing.detached = false;
      this.previewPhases.delete(id);
      this.persist(); this.render(); return;
    }
    this.jobs.push({ id, postId: this.postId, status: "processing", file: null });
    this.persist(); this.render();
  }

  async upload(file: File, resumeId?: string, options: { contentType?: string; onAttach?: (id: string) => void } = {}) {
    if (!file.size || !(file.type.startsWith("video/") || /\.(mp4|mov|m4v|webm|mkv)$/i.test(file.name))) {
      throw new Error("Choose an original video file, such as MP4, MOV, or WebM.");
    }
    this.preparing++;
    let fingerprint: string;
    try { fingerprint = await fingerprintVideo(file); }
    finally { this.preparing--; }
    if (this.closed) return;
    const originals = this.jobs.filter(hasOriginal);
    let job = resumeId ? originals.find(item => item.id === resumeId) : undefined;
    if (resumeId && (!job || !sameVideoFile(job.file, identity(file)) || !job.fingerprint || job.fingerprint !== fingerprint)) {
      throw new Error("This is not the original file for this upload. Reselect the same original; its file details and sampled bytes must match.");
    }
    if (!job) job = originals.find(item => item.status === "uploading" && !item.detached && item.fingerprint === fingerprint && sameVideoFile(item.file, identity(file)));
    if (job && this.active.has(job.id)) throw new Error("This video is already uploading.");
    if (!job) {
      const idempotencyKey = crypto.randomUUID();
      job = { id: `pending-${idempotencyKey}`, postId: this.postId, file: identity(file), status: "uploading", progress: 0,
        pendingCreation: true, fingerprint, idempotencyKey, contentType: options.contentType };
      this.jobs.push(job);
      this.persist();
    }
    if (job.pendingCreation && !job.contentType) job.contentType = options.contentType;
    const current = job;
    this.checks.delete(current);
    const controller = new AbortController();
    this.transfers.set(current.id, controller);
    this.active.add(current.id); current.error = undefined; current.transferLabel = undefined; this.render(); this.onChange();
    try {
      if (current.pendingCreation) {
        const oldId = current.id;
        const created = await this.createJob(current);
        this.active.delete(oldId); this.transfers.delete(oldId);
        current.id = created.id; current.pendingCreation = false;
        this.active.add(current.id); this.transfers.set(current.id, controller);
        this.persist(); this.render();
        if (!current.detached) {
          try { (options.onAttach || this.onAttach)(current.id); }
          catch (error) { this.detach(current.id); throw error; }
          current.pendingAttachment = true;
          this.persist();
        }
      }
      const state = await transferVideo({
        file, videoId: current.id, signal: controller.signal,
        onMeasurement: localVideoDiagnostics(),
        proxy: {
          getState: (videoId) => requestPublishing<VideoState>(`/videos/${encodeURIComponent(videoId)}`),
          getPartUrl: async (videoId, partNumber) =>
            (await requestPublishing<{ url: string }>(`/videos/${encodeURIComponent(videoId)}/parts`, "POST", { partNumber })).url,
          complete: (videoId) => requestPublishing<VideoState>(`/videos/${encodeURIComponent(videoId)}/complete`, "POST", {}),
        },
        onProgress: ({ percentage, label }) => {
          if (current.progress === percentage && current.transferLabel === label) return;
          current.progress = percentage; current.transferLabel = label;
          this.renderProgress(current);
        },
      });
      current.status = state.status; current.processing = state.progress; current.progress = 100;
      await this.notifyVideo(state);
    } catch (error) {
      current.error = message(error);
    }
    finally {
      this.active.delete(current.id); this.transfers.delete(current.id); this.persist(); this.render(); this.schedule(); this.onChange();
    }
  }

  private createJob(job: OriginalUpload) {
    this.persist(true);
    return requestPublishing<{ id: string }>("/videos", "POST", {
      filename: job.file.name, size: job.file.size, contentType: job.contentType || job.file.type || "video/mp4",
      fingerprint: job.fingerprint, idempotencyKey: job.idempotencyKey,
    });
  }
  private async retryProcessing(job: VideoJob) {
    this.checks.delete(job);
    job.error = undefined;
    try {
      await requestPublishing(`/videos/${encodeURIComponent(job.id)}/retry`, "POST", {});
      job.status = "processing"; job.processing = { stage: "queued" }; this.onVideo(job);
    } catch (error) { job.error = message(error); }
    this.persist(); this.render(); this.schedule(); this.onChange();
  }
  private async cancel(job: OriginalUpload) {
    if (!window.confirm("Cancel this original-video upload? The unfinished upload and its block will be removed from this draft.")) return;
    this.checks.delete(job); this.transfers.get(job.id)?.abort();
    job.pendingAttachment = false; job.detached = true; this.persist();
    try {
      if (job.pendingCreation) {
        const oldId = job.id;
        const created = await this.createJob(job);
        job.id = created.id; job.pendingCreation = false;
        this.active.delete(oldId);
        this.persist();
      }
      await requestPublishing(`/videos/${encodeURIComponent(job.id)}/abort`, "POST", {});
      this.jobs = this.jobs.filter((item) => item !== job);
      this.onRemove(job.id);
    } catch (error) { job.error = `Cancellation was not confirmed. ${message(error)}`; }
    this.persist(); this.render(); this.onChange();
  }
  private async notifyVideo(state: VideoState, current = () => true) {
    if (this.closed) return;
    const phase = videoAvailability(state);
    const limited = phase === "limited";
    if (limited) this.earlyPreviews.add(state.id); else this.earlyPreviews.delete(state.id);
    const update = { id: state.id, status: state.status, previewReady: limited };
    this.onVideo(update);
    if (phase === "none") { this.previewPhases.delete(state.id); return; }
    if (this.previewPhases.get(state.id) === phase) return;
    const preview = await requestPublishing<VideoPreview>(`/videos/${encodeURIComponent(state.id)}/preview`);
    if (this.closed || !current()) return;
    this.previewPhases.set(state.id, phase);
    this.onVideo({ ...update, playbackUrl: preview.playbackUrl, posterUrl: preview.posterUrl });
  }

  private persist(required = false) {
    try {
      const jobs = this.jobs.filter(hasOriginal).map(({ error: _error, ...job }) => job);
      localStorage.setItem(this.storageKey, JSON.stringify(jobs));
    }
    catch {
      if (required) throw new Error("Your browser could not save the upload recovery key. Enable storage for this site before starting an original-video upload.");
    }
  }
  private schedule() {
    if (this.timer) clearTimeout(this.timer);
    if (this.closed) return;
    const needsRefresh = this.jobs.some(job => hasOriginal(job)
      ? !job.pendingCreation && !job.detached && job.status === "processing"
      : job.status === "processing" || job.status === "uploading");
    if (needsRefresh) this.timer = setTimeout(() => void this.refresh(), 5000);
  }
  private renderProgress(job: VideoJob) {
    const row = this.progressRows.get(job.id);
    if (!row) return;
    const active = this.active.has(job.id);
    let label: string;
    let percent: number | undefined;
    const pendingCreation = hasOriginal(job) && job.pendingCreation;
    if (pendingCreation) label = active ? "Uploading · starting transfer" : "Upload not confirmed.";
    else if (job.status === "uploading") {
      label = active ? job.transferLabel || "Uploading · checking upload" : hasOriginal(job) ? "Upload interrupted." : "Original upload in progress";
      percent = job.progress;
    } else if (job.status === "processing") {
      label = job.processing ? `Processing · ${processingLabel(job.processing)}` : "Processing film";
      percent = job.processing?.percent;
    } else if (job.status === "failed") label = "Processing failed.";
    else { label = "Ready to preview and publish"; percent = 100; }
    const progress = row.querySelector("progress")!;
    progress.hidden = job.status === "failed" || (pendingCreation === true && !active);
    if (percent === undefined) progress.removeAttribute("value");
    else progress.value = percent;
    progress.setAttribute("aria-label", `${label} — ${job.file?.name ?? "Existing film"}`);
    const progressText = row.querySelector("[data-progress]")!;
    const text = percent === undefined ? label : `${percent}% · ${label}`;
    if (progressText.textContent !== text) progressText.textContent = text;
  }
  private render() {
    const focus = document.activeElement;
    const focusedJob = focus instanceof HTMLButtonElement ? focus.closest<HTMLElement>("[data-film-job]")?.dataset.filmJob : undefined;
    this.list.replaceChildren(); this.progressRows.clear();
    this.list.closest<HTMLElement>("section")!.hidden = !this.jobs.length;
    this.jobs.forEach((job) => {
      const row = document.createElement("div"); row.className = "border border-black p-4";
      row.dataset.filmJob = job.id;
      const title = document.createElement("p"); title.className = "break-words text-sm font-medium"; title.textContent = job.file?.name ?? "Existing film";
      const status = document.createElement("p"); status.className = "mt-2 text-sm leading-relaxed"; status.setAttribute("role", "status");
      status.dataset.progress = "";
      row.append(title, status);
      if (this.hasEarlyPreview(job.id)) {
        const note = document.createElement("p"); note.className = "mt-2 text-sm leading-relaxed";
        note.textContent = "Ready to preview. Open Preview to watch. Publishing waits until processing finishes.";
        row.append(note);
      }
      if (hasOriginal(job) && job.detached) { const note = document.createElement("p"); note.className = "mt-2 text-sm"; note.textContent = "Removed from this draft."; row.append(note); }
      if (job.error) { const error = document.createElement("p"); error.className = "mt-2 text-sm leading-relaxed"; error.setAttribute("role", "alert"); error.textContent = job.error; row.append(error); }
      const progress = document.createElement("progress"); progress.max = 100;
      progress.className = "mt-3"; row.append(progress);
      const canReselect = job.status === "uploading" && hasOriginal(job);
      if (job.retryable !== false && !this.active.has(job.id) && (canReselect || job.status === "failed" || job.error)) {
        const retry = document.createElement("button"); retry.type = "button"; retry.className = "cms-action mt-3"; retry.dataset.tone = "secondary";
        retry.textContent = canReselect ? "Reselect original to resume" : job.status === "failed" ? "Retry processing" : "Check status again";
        retry.addEventListener("click", () => canReselect ? this.onReselect(job.id)
          : job.status === "failed" ? void this.retryProcessing(job) : void this.refresh()); row.append(retry);
      }
      if (canReselect) {
        const cancel = document.createElement("button"); cancel.type = "button"; cancel.className = "cms-action ml-3 mt-3"; cancel.dataset.tone = "quiet";
        cancel.textContent = "Cancel upload"; cancel.addEventListener("click", () => void this.cancel(job)); row.append(cancel);
      }
      if (job.status === "failed") {
        const replace = document.createElement("button"); replace.type = "button"; replace.className = "cms-action ml-3 mt-3"; replace.dataset.tone = "secondary";
        replace.textContent = "Upload another original"; replace.addEventListener("click", () => this.onReselect()); row.append(replace);
      }
      this.list.append(row); this.progressRows.set(job.id, row);
      this.renderProgress(job);
      if (focusedJob === job.id && focus instanceof HTMLButtonElement) {
        const control = [...row.querySelectorAll("button")].find(button => button.textContent === focus.textContent);
        control?.focus({ preventScroll: true });
      }
    });
  }
  destroy() { this.closed = true; if (this.timer) clearTimeout(this.timer); }
}
