import { message, requestPublishing } from "./publishing-api";
import { mountGallery } from "../lib/shared-cms/gallery";
import type { MediaLibraryItem, MediaLibraryPage, MediaVisibility } from "../lib/publishing/library.server";

const visibilityLabels: Record<MediaVisibility, string> = {
  draft: "Current draft", published: "Published", history: "Retained history", pending: "Publication in progress",
};
let pickerSequence = 0;

/** Inline, host-owned picker: no editor/document globals, URLs from response
 * metadata, playback requests, publication changes, or deletion controls. */
export function openLibrary(
  host: HTMLElement, kind: "image" | "video", choose: (item: { id: string; alt?: string }) => void,
): () => void {
  const doc = host.ownerDocument;
  let disposed = false;
  let loading = false;
  let focusAfterLoad = false;
  let generation = 0;
  let offset = 0;
  let query = "";
  let nextOffset: number | null = null;
  const previousOffsets: number[] = [];
  function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") {
    const node = doc.createElement(tag); node.className = className; node.textContent = text; return node;
  }
  function button(text: string) {
    const node = element("button", "cms-action", text);
    node.type = "button"; node.dataset.tone = "secondary"; return node;
  }
  const root = element("section", "min-w-0 space-y-4");
  root.setAttribute("aria-label", kind === "image" ? "Image library" : "Video library");
  const heading = element("h3", "text-base font-medium", kind === "image" ? "Choose an uploaded image" : "Choose an existing video");
  const form = element("form", "flex flex-wrap items-end gap-3");
  const field = element("div", "cms-field min-w-0 flex-1");
  const labelText = element("span", "cms-field-label");
  const label = element("label", "", "Search project, description or ID");
  const input = element("input");
  do { input.id = `publishing-library-search-${++pickerSequence}`; } while (doc.getElementById(input.id));
  label.htmlFor = input.id;
  input.type = "search"; input.maxLength = 100; input.autocomplete = "off";
  labelText.append(label); field.append(labelText, input);
  const search = button("Search"); search.type = "submit";
  const clear = button("Clear search");
  form.append(field, search, clear);
  const note = element("p", "text-sm leading-relaxed", kind === "image"
    ? "Select an image for this draft. Open its caption for saved placements."
    : "Select a video for this draft. Usage shows saved versions only.");
  const status = element("p", "text-sm leading-relaxed");
  status.setAttribute("role", "status"); status.setAttribute("aria-live", "polite"); status.setAttribute("aria-atomic", "true");
  const retry = button("Try loading again"); retry.hidden = true;
  const results = kind === "image" ? element("div", "cms-gallery") : element("ul", "media-results min-w-0 border-y border-black");
  const frame = element("span", "cms-gallery-frame");
  frame.setAttribute("aria-hidden", "true");
  if (kind === "image") results.setAttribute("role", "group");
  results.setAttribute("aria-label", kind === "image" ? "Uploaded images" : "Known videos");
  const paging = element("div", "flex flex-wrap items-center gap-3");
  paging.setAttribute("aria-label", "Media pages");
  const previous = button("Previous");
  const next = button("Next");
  const pageLabel = element("span", "text-sm");
  paging.append(previous, next, pageLabel); paging.hidden = true;
  root.append(heading, form, note, status, retry, results, paging);
  host.append(root);
  const disposeGallery = kind === "image" ? mountGallery(results, frame) : undefined;
  const movedFocus = (event: FocusEvent) => {
    if (!root.contains(event.target as Node)) focusAfterLoad = false;
  };
  const blurredControl = (event: FocusEvent) => {
    // Disabling the focused paging button naturally blurs it. An intentional
    // blur of an enabled control, or focus outside this picker, releases ownership.
    if (!root.contains(event.relatedTarget as Node | null) && !(event.target as HTMLElement).matches(":disabled")) {
      focusAfterLoad = false;
    }
  };
  doc.addEventListener("focusin", movedFocus);
  root.addEventListener("focusout", blurredControl);
  // The caller normally closes the picker. Also cover removed ancestors and
  // Astro swaps so gallery observers/listeners never retain a detached picker.
  const removal = new MutationObserver(() => { if (!root.isConnected) dispose(); });
  removal.observe(doc.documentElement, { childList: true, subtree: true });
  doc.addEventListener("astro:before-swap", dispose, { once: true });
  function dispose() {
    if (disposed) return;
    disposed = true; generation++;
    removal.disconnect(); doc.removeEventListener("astro:before-swap", dispose);
    doc.removeEventListener("focusin", movedFocus); root.removeEventListener("focusout", blurredControl);
    disposeGallery?.(); root.remove();
  }

  function renderItem(item: MediaLibraryItem, single: boolean) {
    // Never use response-supplied URLs. Identifiers are validated before forming
    // an authenticated image path or passing a selection back to the editor.
    const valid = item.kind === kind && (kind === "image"
      ? /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(item.id)
      : /^[a-zA-Z0-9_-]{1,128}$/.test(item.id));
    if (!valid) throw new Error("The media library returned an invalid item. Try loading again.");
    const row = kind === "image" ? element("div", "cms-gallery-item") : element("li", "min-w-0 space-y-3 py-4");
    const select = kind === "image" ? element("button", "cms-thumbnail") : button("Choose video");
    select.type = "button";
    select.setAttribute("aria-label", `Choose ${kind}: ${item.label}`);
    select.addEventListener("click", () => {
      if (!disposed && !root.hasAttribute("aria-busy")) choose({ id: item.id, ...(item.alt ? { alt: item.alt } : {}) });
    });
    const metadata = kind === "image" ? element("details", "cms-gallery-caption space-y-2") : row;
    if (kind === "image") {
      const image = element("img");
      image.src = `/api/admin/publishing/images/${encodeURIComponent(item.id)}`;
      image.alt = ""; image.loading = "lazy";
      const unavailable = element("span", "cms-gallery-error", "Image preview unavailable");
      unavailable.hidden = true;
      image.addEventListener("error", () => { image.hidden = true; unavailable.hidden = false; });
      select.append(image, unavailable);
      metadata.append(element("summary", "cursor-pointer font-medium", item.label));
      if (single) metadata.setAttribute("open", "");
      row.append(select, metadata);
    } else row.append(element("p", "break-words text-sm font-medium", item.label));
    metadata.append(element("p", "cms-note break-words", `ID: ${item.id}`));
    const states = (Object.keys(visibilityLabels) as MediaVisibility[]).filter((state) => item.visibility[state]);
    metadata.append(element("p", "text-sm", states.length
      ? states.map((state) => visibilityLabels[state]).join(" · ")
      : "No saved placement found. This does not mean it is safe to delete."));
    if (item.usedIn.length) {
      const usages = element("ul", "space-y-1 text-sm");
      usages.setAttribute("aria-label", "Used in");
      for (const use of item.usedIn) {
        usages.append(element("li", "break-words",
          `${use.title} — ${visibilityLabels[use.visibility]}, revision ${use.revision}`));
      }
      metadata.append(usages);
      if (item.usageCount > item.usedIn.length) {
        const remaining = item.usageCount - item.usedIn.length;
        metadata.append(element("p", "text-sm", `And ${remaining} other saved placement${remaining === 1 ? "" : "s"}.`));
      }
    }
    if (kind === "video") row.append(element("p", "text-sm", "Readiness is checked after selection."), select);
    return row;
  }
  async function load(focusResults = false) {
    if (disposed || loading) return;
    loading = true;
    focusAfterLoad = focusResults && root.contains(doc.activeElement);
    const request = ++generation;
    root.setAttribute("aria-busy", "true"); status.textContent = "Loading library…";
    // Disable before hiding: the native blur is owned by this refresh, not an
    // intentional departure (keyboard retry must retain its return target).
    retry.disabled = true; retry.hidden = true;
    search.disabled = true; clear.disabled = true; previous.disabled = true; next.disabled = true;
    results.querySelectorAll("button").forEach((node) => { node.disabled = true; });
    try {
      const params = new URLSearchParams({ kind, q: query, limit: "12", offset: String(offset) });
      const page = await requestPublishing<MediaLibraryPage>(`/media?${params}`);
      if (disposed || request !== generation) return;
      const rows = page.items.map(item => renderItem(item, page.items.length === 1));
      frame.removeAttribute("data-visible");
      results.replaceChildren(...rows);
      if (kind === "image") results.prepend(frame);
      nextOffset = page.nextOffset;
      status.textContent = rows.length
        ? `${rows.length} ${kind}${rows.length === 1 ? "" : "s"} shown.`
        : query ? "No matching media. Try another project, description or ID."
          : `No ${kind === "image" ? "images" : "videos"} in this library yet. Upload one using the upload controls.`;
      paging.hidden = !previousOffsets.length && nextOffset === null;
      previous.disabled = !previousOffsets.length; next.disabled = nextOffset === null;
      pageLabel.textContent = `Page ${previousOffsets.length + 1}`;
      // Refreshes may finish after the author has deliberately moved elsewhere.
      if (focusAfterLoad) (results.querySelector("button") || input).focus();
    } catch (error) {
      if (disposed || request !== generation) return;
      results.replaceChildren(); paging.hidden = true;
      status.textContent = message(error); retry.disabled = false; retry.hidden = false;
      if (focusAfterLoad) retry.focus();
    } finally {
      if (!disposed && request === generation) {
        loading = false; root.removeAttribute("aria-busy"); search.disabled = clear.disabled = retry.disabled = false;
      }
    }
  }
  form.addEventListener("submit", (event) => {
    event.preventDefault(); if (disposed || loading) return;
    query = input.value.trim(); offset = 0; previousOffsets.length = 0; void load(true);
  });
  clear.addEventListener("click", () => {
    if (disposed || loading) return;
    input.value = ""; query = ""; offset = 0; previousOffsets.length = 0;
    input.focus(); void load();
  });
  previous.addEventListener("click", () => {
    if (disposed || loading || !previousOffsets.length) return;
    offset = previousOffsets.pop()!; void load(true);
  });
  next.addEventListener("click", () => {
    if (disposed || loading || nextOffset === null) return;
    previousOffsets.push(offset); offset = nextOffset; void load(true);
  });
  retry.addEventListener("click", () => { if (!disposed && !retry.hidden) void load(true); });
  input.focus(); void load();
  return dispose;
}
