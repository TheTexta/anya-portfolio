import type { Upload } from "../lib/publishing/uploads.server";
import { PublishingError, requestPublishing } from "./publishing-api";

const names = { image: "Blog image", homepage: "Homepage image", video: "Film", pdf: "Résumé PDF" };
const name = (item: Upload) => item.label || `${names[item.kind]} ${item.id.slice(0, 8)}`;
const statusOf = (item: Upload) => item.pending ? `Cleanup pending. ${item.blocked || ""}` : item.blocked || "No saved uses";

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
  const list = get("list"), status = get("status"), info = get("info"), preview = get("preview"), note = get("note");
  const previous = button("prev"), next = button("next"), refresh = button("refresh");
  const close = button("close"), remove = button("remove"), confirm = button("confirm");
  const dialog = document.getElementById("inspect-upload") as HTMLDialogElement;
  let offset = 0, generation = 0;
  let selected: Upload | undefined;
  let deleting = false;
  let dispose: (() => void) | undefined;

  function render(item: Upload) {
    const li = document.createElement("li");
    li.className = "flex flex-wrap items-center gap-x-5 gap-y-2 py-4 text-sm";
    if (!item.pending && (item.kind === "image" || item.kind === "homepage")) {
      li.append(photo(item, "h-20 w-24 object-contain object-left"));
    }
    const body = document.createElement("div");
    body.className = "min-w-0 flex-1 basis-40 space-y-1 [overflow-wrap:anywhere]";
    const title = document.createElement("p"); title.className = "text-base font-medium"; title.textContent = name(item);
    const date = document.createElement("p"); date.className = "cms-note";
    date.textContent = `${names[item.kind]} · ${new Date(item.createdAt).toLocaleDateString()}`;
    const usage = document.createElement("p"); usage.textContent = statusOf(item);
    body.append(title, date, usage);
    const inspect = document.createElement("button");
    inspect.className = "cms-link min-h-11"; inspect.textContent = "Inspect";
    inspect.setAttribute("aria-label", `Inspect ${name(item)}`); inspect.setAttribute("aria-haspopup", "dialog");
    inspect.onclick = () => void open(item);
    li.append(body, inspect);
    return li;
  }

  async function load(notice = "") {
    previous.hidden = next.hidden = true;
    refresh.disabled = filter.disabled = true;
    list.replaceChildren();
    status.textContent = `${notice}Loading uploads…`;
    try {
      const page = await requestPublishing<{ items: Upload[]; more: boolean }>(`/uploads?kind=${filter.value}&offset=${offset}`);
      if (!page.items.length && offset) { offset = 0; return await load(notice); }
      list.replaceChildren(...page.items.map(render));
      previous.hidden = !offset;
      next.hidden = !page.more;
      status.textContent = notice + (page.items.length ? `Showing ${offset + 1}–${offset + page.items.length}, newest first.` : "No uploads here yet.");
    } catch {
      status.textContent = `${notice}Couldn’t load uploads. Refresh to try again.`;
    } finally { refresh.disabled = filter.disabled = false; }
  }

  async function open(row: Upload) {
    const request = ++generation;
    selected = undefined;
    get("title").textContent = name(row);
    note.textContent = "Checking usage…";
    info.replaceChildren(); preview.replaceChildren();
    close.textContent = "Close"; confirm.hidden = remove.hidden = true;
    dialog.showModal(); close.focus();
    const id = encodeURIComponent(row.id);
    try {
      const item = await requestPublishing<Upload>(`/uploads/${id}?kind=${row.kind}`);
      if (!dialog.open || request !== generation) return;
      if (item.id !== row.id || item.kind !== row.kind || item.createdAt !== row.createdAt) throw new Error();
      selected = item;
      get("title").textContent = name(item);
      const details = document.createElement("p");
      details.textContent = [names[item.kind], new Date(item.createdAt).toLocaleString(), item.dimensions,
        item.size && `${item.size.toLocaleString()} bytes`, item.videoStatus].filter(Boolean).join(" · ");
      const identity = document.createElement("p"); identity.className = "cms-note"; identity.textContent = `ID: ${item.id}`;
      info.append(details, identity);
      for (const use of item.locations) {
        const link = document.createElement("a"); link.className = "cms-link block";
        link.href = `/admin/posts/${encodeURIComponent(use.postId)}`;
        link.textContent = `${use.title} (${use.visibility}, revision ${use.revision})`;
        info.append(link);
      }
      if (item.placements > item.locations.length) info.append(`Showing ${item.locations.length} of ${item.placements} saved uses.`);
      note.textContent = statusOf(item);
      remove.hidden = item.blocked !== null || item.placements !== 0;
      remove.textContent = item.pending ? "Retry cleanup" : "Delete file";
      if (item.pending) return;
      if (item.kind === "pdf") {
        const link = document.createElement("a"); link.className = "cms-link";
        link.href = `/api/admin/publishing/uploads/${id}/pdf`; link.textContent = "Download PDF"; preview.append(link);
      } else if (item.kind !== "video") {
        preview.append(photo(item, "w-full max-h-[36dvh] object-contain"));
      } else if (item.videoStatus === "ready" || item.videoStatus === "published") {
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

  dialog.oncancel = event => { if (deleting) event.preventDefault(); };
  dialog.onclose = () => {
    generation++; selected = undefined;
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
  previous.onclick = () => { offset -= 12; void load(); status.focus(); };
  next.onclick = () => { offset += 12; void load(); status.focus(); };
  filter.onchange = () => { offset = 0; void load(); };
  refresh.onclick = () => void load();
  void load();
}
