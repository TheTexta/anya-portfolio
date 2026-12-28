import type { Upload } from "../lib/publishing/uploads.server";
import { createMediaClient, type Asset } from "../lib/dextery-media/dextery-media";
import { isSharedMediaKind, isSharedMediaType, sharedMediaBase, sharedMediaKinds } from "../lib/shared-media";
import { PublishingError, requestPublishing } from "./publishing-api";

const names = { image: "Project image", homepage: "Homepage image", video: "Film", pdf: "Résumé PDF" };
const name = (item: Upload) => item.label || (item.kind === "pdf" ? names.pdf : `Untitled ${names[item.kind].toLowerCase()}`);
const projectUses = (count: number) => `${count} saved project ${count === 1 ? "use" : "uses"}`;
function usageSummary(item: Upload) {
  if (item.pending) return "Cleanup pending";
  const protection = item.blocked === "Public video link or retirement in progress"
    ? "Film publication reference or retirement in progress" : item.blocked;
  if (!item.placements) return protection || "No saved project uses";
  const count = projectUses(item.placements);
  return protection && protection !== "Used by posts or saved revisions" ? `${count} · ${protection}` : count;
}
const useLabels: Record<string, string> = { draft: "Saved draft", history: "Saved history", pending: "Preparing publication", published: "Published project" };
const filmStatus: Record<string, string> = {
  uploading: "Upload incomplete. Open the project and reselect the original to resume.",
  processing: "Processing film",
  ready: "Ready to preview and publish with a project",
  published: "Ready to preview and publish with a project",
  failed: "Processing failed. Open the project to retry or replace this film.",
};
const sharedStatus: Record<Asset["status"], string> = {
  uploading: "Upload incomplete. Reselect the original to resume.",
  processing: "Processing…",
  ready: "Ready for private preview.",
  published: "Published in the shared library.",
  failed: "Processing failed. Retry processing to check the file again.",
};
const pageSize = 12;

function photo(item: Upload, style: string) {
  const image = document.createElement("img");
  image.className = style;
  image.alt = "";
  image.src = `${item.kind === "homepage" ? "/api/admin/uploads" : "/api/admin/publishing/images"}/${encodeURIComponent(item.id)}`;
  image.onerror = () => image.replaceWith("Preview unavailable");
  return image;
}

if (document.getElementById("uploads")) initialize();

function initialize() {
  const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(`upload-${id}`) as T;
  const button = (id: string) => get<HTMLButtonElement>(id);
  const filter = get<HTMLSelectElement>("kind");
  const searchInput = get<HTMLInputElement>("search");
  const clear = button("clear");
  const find = button("find");
  const list = get("list"), status = get("status"), info = get("info"), preview = get("preview"), note = get("note");
  const previous = button("prev"), next = button("next"), refresh = button("refresh");
  const close = button("close"), remove = button("remove"), confirm = button("confirm");
  const retry = document.getElementById("upload-retry") as HTMLButtonElement | null;
  const dialog = document.getElementById("inspect-upload") as HTMLDialogElement;
  const shared = createMediaClient(sharedMediaBase);
  const uploadForm = document.querySelector<HTMLFormElement>("#shared-media-upload");
  let offset = 0, generation = 0, listGeneration = 0;
  let search = "";
  let continuation: number | null = null;
  const priorOffsets: number[] = [];
  let poll: number | undefined;
  let selected: Upload | undefined;
  let deleting = false;
  let sharedBusy = false;
  let dispose: (() => void) | undefined;

  function render(title: string, details: string, state: string, inspectItem: (status: HTMLParagraphElement) => void, thumbnail?: HTMLImageElement) {
    const li = document.createElement("li");
    li.className = "flex flex-wrap items-center gap-x-5 gap-y-2 py-4 text-sm";
    if (thumbnail) li.append(thumbnail);
    const body = document.createElement("div");
    body.className = "min-w-0 flex-1 basis-40 space-y-1 [overflow-wrap:anywhere]";
    const label = document.createElement("p"); label.className = "text-base font-medium"; label.textContent = title;
    const metadata = document.createElement("p"); metadata.className = "cms-note"; metadata.textContent = details;
    const usage = document.createElement("p"); usage.textContent = state;
    body.append(label, metadata, usage);
    const inspect = document.createElement("button");
    inspect.className = "cms-link cms-target"; inspect.textContent = "Inspect";
    inspect.setAttribute("aria-label", `Inspect ${title}`); inspect.setAttribute("aria-haspopup", "dialog");
    inspect.onclick = () => inspectItem(usage);
    li.append(body, inspect);
    return li;
  }

  async function load(notice = "") {
    const request = ++listGeneration;
    const kind = filter.value.slice("shared-".length);
    const sharedView = uploadForm && filter.value.startsWith("shared-");
    previous.hidden = next.hidden = true;
    refresh.disabled = filter.disabled = find.disabled = true;
    list.replaceChildren();
    status.textContent = `${notice}Loading uploads…`;
    try {
      let rows: HTMLLIElement[], nextOffset: number | null;
      if (sharedView && isSharedMediaKind(kind)) {
        const page = await shared.list({ kind, limit: pageSize, offset, q: search || undefined });
        rows = page.items.filter(item => item.project === "anya" && item.kind === kind)
          .map(item => render(item.filename, sharedMediaKinds[kind].name, sharedStatus[item.status], status => void openShared(item, status)));
        nextOffset = offset + pageSize < page.total ? offset + pageSize : null;
      } else {
        const query = new URLSearchParams({ kind: filter.value, offset: String(offset) });
        if (search) query.set("q", search);
        const page = await requestPublishing<{ items: Upload[]; more: boolean; nextOffset?: number | null }>(`/uploads?${query}`);
        rows = page.items.map(item => render(name(item), `${names[item.kind]} · ${new Date(item.createdAt).toLocaleDateString()}`,
          usageSummary(item), () => void open(item), !item.pending && (item.kind === "image" || item.kind === "homepage")
            ? photo(item, "h-20 w-24 object-contain object-left") : undefined));
        nextOffset = page.nextOffset ?? (page.more ? offset + pageSize : null);
      }
      if (request !== listGeneration) return;
      if (!rows.length && offset && !search) { offset = 0; priorOffsets.length = 0; return await load(notice); }
      list.replaceChildren(...rows);
      continuation = nextOffset;
      previous.hidden = !priorOffsets.length;
      next.hidden = nextOffset === null;
      status.textContent = notice + (search
        ? rows.length ? `${rows.length} ${rows.length === 1 ? "match" : "matches"} for “${search}”, newest first.`
          : nextOffset === null ? "No more matching uploads." : "No matches here. Choose Next to search more uploads."
        : rows.length ? `Showing ${offset + 1}–${offset + rows.length}, newest first.` : "No uploads here yet.");
    } catch {
      if (request === listGeneration) status.textContent = `${notice}Couldn’t load uploads. Refresh to try again.`;
    } finally {
      if (request === listGeneration) refresh.disabled = filter.disabled = find.disabled = false;
    }
  }

  function openDialog(title: string, message: string) {
    const request = ++generation;
    selected = undefined;
    get("title").textContent = title;
    note.textContent = message;
    info.replaceChildren(); preview.replaceChildren();
    close.textContent = "Close"; confirm.hidden = remove.hidden = true;
    if (retry) { retry.hidden = true; retry.onclick = null; }
    dialog.showModal(); close.focus();
    return request;
  }

  async function open(row: Upload) {
    const request = openDialog(name(row), "Checking usage…");
    const id = encodeURIComponent(row.id);
    try {
      const item = await requestPublishing<Upload>(`/uploads/${id}?kind=${row.kind}`);
      if (!dialog.open || request !== generation) return;
      if (item.id !== row.id || item.kind !== row.kind || item.createdAt !== row.createdAt) throw new Error();
      selected = item;
      get("title").textContent = name(item);
      const details = document.createElement("p");
      details.textContent = [names[item.kind], new Date(item.createdAt).toLocaleString(), item.dimensions,
        item.size && `${item.size.toLocaleString()} bytes`].filter(Boolean).join(" · ");
      const identity = document.createElement("p"); identity.className = "cms-note"; identity.textContent = `ID: ${item.id}`;
      info.append(details, identity);
      for (const use of item.locations) {
        const link = document.createElement("a"); link.className = "cms-link block";
        link.href = `/admin/posts/${encodeURIComponent(use.postId)}`;
        link.textContent = `${use.title} · ${useLabels[use.visibility] ?? use.visibility} · Revision ${use.revision}`;
        info.append(link);
      }
      if (item.placements > item.locations.length) info.append(`Showing ${item.locations.length} of ${projectUses(item.placements)}.`);
      const availability = item.videoStatus === "processing" && item.previewReady
        ? "Ready to preview. Film processing continues before publication."
        : item.videoStatus ? filmStatus[item.videoStatus] : "";
      const privatePreview = !item.pending && item.kind !== "video" ? "The Media preview requires an editor account." : "";
      const liveUse = item.usedInPublishedProject ? "Used on the live site." : "";
      note.textContent = [usageSummary(item), liveUse, availability, privatePreview].filter(Boolean).join(" · ");
      remove.hidden = item.blocked !== null || item.placements !== 0;
      remove.textContent = item.pending ? "Retry cleanup" : "Delete file";
      if (item.pending) return;
      if (item.kind === "pdf") {
        const link = document.createElement("a"); link.className = "cms-link cms-target";
        link.href = `/api/admin/publishing/uploads/${id}/pdf`; link.textContent = "Download PDF"; preview.append(link);
      } else if (item.kind !== "video") {
        preview.append(photo(item, "w-full max-h-[36dvh] object-contain"));
      } else if (item.videoStatus === "ready" || item.videoStatus === "published" || item.previewReady) {
        const [source, { createFilmPlayer }] = await Promise.all([
          requestPublishing<{ playbackUrl: string; posterUrl?: string }>(`/videos/${id}/preview`), import("../lib/video-playback"),
        ]);
        if (!dialog.open || request !== generation || !confirm.hidden) return;
        const video = document.createElement("video");
        video.playsInline = true; video.preload = "none"; video.className = "max-h-[36dvh] w-full";
        preview.append(video);
        const player = createFilmPlayer(video, { controls: "below" });
        dispose = () => player.dispose();
        player.setSource(source.playbackUrl, { poster: source.posterUrl || "" });
      }
    } catch {
      if (request !== generation || !dialog.open || !confirm.hidden) return;
      if (selected) preview.textContent = "Preview unavailable.";
      else note.textContent = "Couldn’t verify this upload. Close and refresh Media.";
    }
  }

  async function openShared(row: Asset, rowStatus: HTMLParagraphElement) {
    if (!retry) return;
    const request = openDialog(row.filename, "Checking the shared file…");
    const isCurrent = () => dialog.open && request === generation;
    const details = document.createElement("p");
    const identity = document.createElement("p");
    identity.className = "cms-note";
    identity.textContent = `ID: ${row.id}`;
    info.append(details, identity);

    async function update() {
      if (!retry || !isCurrent()) return;
      try {
        const item = await shared.get(row.id);
        if (!isCurrent()) return;
        if (item.id !== row.id || item.project !== "anya" || item.kind !== row.kind || !isSharedMediaKind(item.kind)) throw new Error();
        get("title").textContent = item.filename;
        details.textContent = `${sharedMediaKinds[item.kind].name} · ${item.size.toLocaleString()} bytes`;
        rowStatus.textContent = note.textContent = sharedStatus[item.status];
        retry.hidden = true;
        if (item.status === "processing") {
          poll = window.setTimeout(() => void update(), 2_000);
        } else if (item.status === "uploading" && uploader && !uploader.busy()) {
          retry.hidden = false;
          retry.textContent = "Resume upload";
          retry.onclick = () => { dialog.close(); uploader.resume(item); };
        } else if (item.status === "failed") {
          retry.hidden = false;
          retry.textContent = "Retry processing";
          retry.onclick = async () => {
            if (sharedBusy) return;
            sharedBusy = retry.disabled = close.disabled = true;
            note.textContent = "Retrying processing…";
            try {
              await shared.retry(item.id);
              await update();
            } catch {
              note.textContent = "The retry wasn’t confirmed. Close and refresh to check the file.";
            } finally {
              sharedBusy = retry.disabled = close.disabled = false;
              if (isCurrent()) close.focus();
            }
          };
        } else if (item.status === "ready" || item.status === "published") {
          try {
            const source = await shared.preview(item.id);
            if (source.id !== item.id) throw new Error("Unexpected shared preview");
            if (isCurrent()) dispose = showSharedPreview(preview, item, source.playbackUrl);
          } catch {
            if (isCurrent()) preview.textContent = "Preview unavailable. Reopen this file to try again.";
          }
        }
      } catch {
        if (isCurrent()) note.textContent = "Couldn’t check this file. Close and refresh Media.";
      }
    }
    await update();
  }

  const uploader = uploadForm && setupSharedUpload(uploadForm, shared, (asset) => {
    if (!isSharedMediaKind(asset.kind)) return;
    filter.value = `shared-${asset.kind}`;
    searchInput.value = "";
    startSearch();
  });

  dialog.oncancel = event => { if (deleting || sharedBusy) event.preventDefault(); };
  dialog.onclose = () => {
    generation++; selected = undefined;
    window.clearTimeout(poll);
    dispose?.(); dispose = undefined; preview.replaceChildren();
  };
  close.onclick = () => dialog.close();
  remove.onclick = () => {
    if (!selected || remove.hidden) return;
    remove.hidden = true; confirm.hidden = false;
    note.textContent = selected.pending ? "Finish deleting the remaining files? This can’t be undone."
      : "Permanently delete this upload and its generated files? Unsaved edits may still use it. This can’t be undone.";
    close.textContent = "Cancel"; close.focus();
  };
  confirm.onclick = async () => {
    const item = selected;
    if (!item || deleting || confirm.hidden || !dialog.open) return;
    deleting = confirm.disabled = close.disabled = true;
    note.textContent = "Checking usage and removing files…";
    try {
      const result = await requestPublishing<{ deletedId: string; kind: string }>(`/uploads/${encodeURIComponent(item.id)}/delete`, "POST", {
        kind: item.kind, createdAt: item.createdAt, pending: item.pending, confirm: "delete-permanently",
      });
      if (result.deletedId !== item.id || result.kind !== item.kind) throw new Error();
      dialog.close(); status.focus();
      void load(`Deleted “${name(item)}”. `);
    } catch (error) {
      confirm.hidden = true; close.textContent = "Close";
      note.textContent = error instanceof PublishingError ? error.message : "Removal not confirmed. Refresh Media to check.";
    } finally {
      deleting = confirm.disabled = close.disabled = false;
      if (dialog.open) close.focus();
    }
  };
  function startSearch() {
    search = searchInput.value.trim();
    clear.hidden = !search;
    offset = 0; priorOffsets.length = 0;
    void load();
  }
  previous.onclick = () => { offset = priorOffsets.pop() ?? 0; void load(); status.focus(); };
  next.onclick = () => {
    if (continuation === null) return;
    priorOffsets.push(offset); offset = continuation; void load(); status.focus();
  };
  get<HTMLFormElement>("search-form").onsubmit = event => { event.preventDefault(); startSearch(); };
  clear.onclick = () => { searchInput.value = ""; startSearch(); searchInput.focus(); };
  filter.onchange = startSearch;
  refresh.onclick = () => void load();
  void load();
}

function showSharedPreview(host: HTMLElement, item: Asset, playbackUrl: string) {
  const url = new URL(playbackUrl);
  const local = import.meta.env.DEV && url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((!local && url.protocol !== "https:") || url.username || url.password) throw new Error("Invalid preview address");
  const unavailable = "Preview unavailable. Reopen this file to try again.";
  if (item.kind === "image" || item.kind === "gif") {
    const image = document.createElement("img");
    image.className = "w-full max-h-[36dvh] object-contain";
    image.alt = "";
    image.onerror = () => { if (image.parentElement === host) host.textContent = unavailable; };
    image.src = url.href;
    host.replaceChildren(image);
  } else if (item.kind === "audio") {
    const audio = document.createElement("audio");
    audio.className = "w-full";
    audio.controls = true;
    audio.preload = "none";
    audio.onerror = () => { if (audio.parentElement === host) host.textContent = unavailable; };
    audio.src = url.href;
    host.replaceChildren(audio);
    return () => {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    };
  } else if (item.kind === "document") {
    const link = document.createElement("a");
    link.className = "cms-link min-h-11";
    link.textContent = "Download PDF";
    link.href = url.href;
    link.target = "_blank";
    link.rel = "noreferrer";
    host.replaceChildren(link);
  }
}

function setupSharedUpload(form: HTMLFormElement, client: ReturnType<typeof createMediaClient>, refresh: (item: Asset) => void) {
  const input = form.querySelector<HTMLInputElement>("#shared-media-file")!;
  const start = form.querySelector<HTMLButtonElement>("#shared-media-start")!;
  const reset = form.querySelector<HTMLButtonElement>("#shared-media-reset")!;
  const status = form.querySelector<HTMLElement>("#shared-media-status")!;
  let resume: Asset | undefined;
  let busy = false;

  function setResume(item?: Asset) {
    resume = item;
    start.textContent = item ? "Resume upload" : "Upload file";
    reset.hidden = !item;
  }

  input.disabled = start.disabled = false;
  reset.onclick = () => {
    setResume();
    input.value = status.textContent = "";
    input.focus();
  };
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (busy) return;
    const file = input.files?.[0];
    if (!file?.size || !isSharedMediaType(file.type)) {
      status.textContent = "Choose an image, GIF, audio file or PDF with content.";
      input.focus();
      return;
    }
    busy = input.disabled = start.disabled = reset.disabled = true;
    status.textContent = "Preparing upload…";
    try {
      const result = await client.upload(file, {
        resumeId: resume?.id,
        onCreated: setResume,
        onProgress: percent => {
          status.textContent = percent === 100 ? "Confirming upload…" : `Uploading… ${Math.round(percent)}%`;
        },
      });
      if (result.status === "uploading") {
        setResume(result);
        status.textContent = sharedStatus.uploading;
      } else {
        setResume();
        input.value = "";
        status.textContent = `Upload received: ${result.filename}. Inspect it below to check its status.`;
      }
      refresh(result);
    } catch (error) {
      if (error instanceof Error && error.message === "Reselect the same original file to resume this upload.") {
        status.textContent = error.message;
      } else {
        status.textContent = resume ? "The upload wasn’t confirmed. Reselect the same original to resume, or refresh Media to check its status."
          : "The upload wasn’t confirmed. Check the shared library for the file before uploading again.";
      }
      if (resume) refresh(resume);
    } finally {
      busy = input.disabled = start.disabled = reset.disabled = false;
    }
  };
  return {
    busy: () => busy,
    resume: (item: Asset) => {
      if (busy) return;
      setResume(item);
      input.value = "";
      status.textContent = `Reselect the original “${item.filename}” to resume.`;
      input.focus();
    },
  };
}
