import { message, requestPublishing } from "./publishing-api";
import type { MediaLibraryItem, MediaLibraryPage, MediaVisibility } from "../lib/publishing/library.server";

const visibilityLabels: Record<MediaVisibility, string> = {
  draft: "Current draft", published: "Published", history: "Retained history", pending: "Publication in progress",
};

/** Inline, host-owned picker: no editor/document globals, URLs from response
 * metadata, playback requests, publication changes, or deletion controls. */
export function openLibrary(
  host: HTMLElement, kind: "image" | "video", choose: (item: { id: string; alt?: string }) => void,
): () => void {
  const doc = host.ownerDocument;
  let disposed = false;
  let generation = 0;
  let offset = 0;
  let query = "";
  let nextOffset: number | null = null;
  const previousOffsets: number[] = [];
  function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") {
    const node = doc.createElement(tag); node.className = className; node.textContent = text; return node;
  }
  function button(text: string) {
    const node = element("button", "publishing-button", text); node.type = "button"; return node;
  }
  const root = element("section", "min-w-0 space-y-4");
  root.setAttribute("aria-label", kind === "image" ? "Image library" : "Video library");
  const heading = element("h3", "text-base font-medium", kind === "image" ? "Choose an uploaded image" : "Choose an existing video");
  const form = element("form", "flex flex-wrap items-end gap-3");
  const label = element("label", "block min-w-0 flex-1 text-sm", "Search project, description or ID");
  const input = element("input", "publishing-field mt-2");
  input.type = "search"; input.maxLength = 100; input.autocomplete = "off";
  label.append(input);
  const search = button("Search"); search.type = "submit";
  const clear = button("Clear search");
  form.append(label, search, clear);
  const note = element("p", "text-sm leading-relaxed",
    "Choose media for this draft. Usage shows saved versions only. Choosing an item won’t publish it.");
  const status = element("p", "text-sm leading-relaxed");
  status.setAttribute("role", "status"); status.setAttribute("aria-live", "polite"); status.setAttribute("aria-atomic", "true");
  const retry = button("Try loading again"); retry.hidden = true;
  const results = element("ul", "media-results min-w-0 border-y border-black");
  results.setAttribute("aria-label", kind === "image" ? "Uploaded images" : "Known videos");
  const paging = element("div", "flex flex-wrap items-center gap-3");
  paging.setAttribute("aria-label", "Media pages");
  const previous = button("Previous");
  const next = button("Next");
  const pageLabel = element("span", "text-sm");
  paging.append(previous, next, pageLabel); paging.hidden = true;
  root.append(heading, form, note, status, retry, results, paging);
  host.append(root);

  function renderItem(item: MediaLibraryItem) {
    // Never use response-supplied URLs. Identifiers are validated before forming
    // an authenticated image path or passing a selection back to the editor.
    const valid = item.kind === kind && (kind === "image"
      ? /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(item.id)
      : /^[a-zA-Z0-9_-]{1,128}$/.test(item.id));
    if (!valid) throw new Error("The media library returned an invalid item. Try loading again.");
    const row = element("li", "min-w-0 space-y-3 py-4");
    if (kind === "image") {
      const image = element("img", "h-32 w-full object-contain");
      image.src = `/api/admin/publishing/images/${encodeURIComponent(item.id)}`;
      image.alt = ""; image.loading = "lazy"; image.width = 320; image.height = 128;
      const unavailable = element("p", "text-sm", "Image preview unavailable. The uploaded image is still listed below.");
      unavailable.hidden = true;
      image.addEventListener("error", () => { image.hidden = true; unavailable.hidden = false; });
      row.append(image, unavailable);
    }
    row.append(element("p", "break-words text-sm font-medium", item.label));
    row.append(element("p", "cms-note break-words", `ID: ${item.id}`));
    const states = (Object.keys(visibilityLabels) as MediaVisibility[]).filter((state) => item.visibility[state]);
    row.append(element("p", "text-sm", states.length
      ? states.map((state) => visibilityLabels[state]).join(" · ")
      : "No saved placement found. This does not mean it is safe to delete."));
    if (item.usedIn.length) {
      const usages = element("ul", "space-y-1 text-sm");
      usages.setAttribute("aria-label", "Used in");
      for (const use of item.usedIn) {
        usages.append(element("li", "break-words",
          `${use.title} — ${visibilityLabels[use.visibility]}, revision ${use.revision}`));
      }
      row.append(usages);
      if (item.usageCount > item.usedIn.length) {
        const remaining = item.usageCount - item.usedIn.length;
        row.append(element("p", "text-sm", `And ${remaining} other saved placement${remaining === 1 ? "" : "s"}.`));
      }
    }
    if (kind === "video") row.append(element("p", "text-sm", "Upload and processing status will be checked after selection."));
    const select = button(kind === "image" ? "Choose image" : "Choose video");
    select.setAttribute("aria-label", `${select.textContent}: ${item.label}`);
    select.addEventListener("click", () => {
      if (!disposed && !root.hasAttribute("aria-busy")) choose({ id: item.id, ...(item.alt ? { alt: item.alt } : {}) });
    });
    row.append(select); return row;
  }
  async function load(focusResults = false) {
    const request = ++generation;
    root.setAttribute("aria-busy", "true"); status.textContent = "Loading library…";
    retry.hidden = true; search.disabled = true; previous.disabled = true; next.disabled = true;
    results.querySelectorAll("button").forEach((node) => { node.disabled = true; });
    try {
      const params = new URLSearchParams({ kind, q: query, limit: "12", offset: String(offset) });
      const page = await requestPublishing<MediaLibraryPage>(`/media?${params}`);
      if (disposed || request !== generation) return;
      const rows = page.items.map(renderItem);
      results.replaceChildren(...rows); nextOffset = page.nextOffset;
      status.textContent = rows.length
        ? `${rows.length} ${kind}${rows.length === 1 ? "" : "s"} shown.`
        : query ? "No matching media. Try another project, description or ID."
          : `No ${kind === "image" ? "images" : "videos"} in this library yet. Upload one using the upload controls.`;
      paging.hidden = !previousOffsets.length && nextOffset === null;
      previous.disabled = !previousOffsets.length; next.disabled = nextOffset === null;
      pageLabel.textContent = `Page ${previousOffsets.length + 1}`;
      if (focusResults) results.querySelector("button")?.focus();
    } catch (error) {
      if (disposed || request !== generation) return;
      results.replaceChildren(); paging.hidden = true;
      status.textContent = message(error); retry.hidden = false;
    } finally {
      if (!disposed && request === generation) { root.removeAttribute("aria-busy"); search.disabled = false; }
    }
  }
  form.addEventListener("submit", (event) => {
    event.preventDefault(); if (disposed) return;
    query = input.value.trim(); offset = 0; previousOffsets.length = 0; void load(true);
  });
  clear.addEventListener("click", () => {
    if (disposed) return;
    input.value = ""; query = ""; offset = 0; previousOffsets.length = 0;
    input.focus(); void load();
  });
  previous.addEventListener("click", () => {
    if (disposed || !previousOffsets.length) return;
    offset = previousOffsets.pop()!; void load(true);
  });
  next.addEventListener("click", () => {
    if (disposed || nextOffset === null) return;
    previousOffsets.push(offset); offset = nextOffset; void load(true);
  });
  retry.addEventListener("click", () => { if (!disposed) void load(true); });
  input.focus(); void load();
  return () => { disposed = true; generation++; root.remove(); };
}
