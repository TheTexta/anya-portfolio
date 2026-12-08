import { message, PublishingError, requestPublishing, type WorkCategory } from "./publishing-api";

const root = document.getElementById("publishing-home");
if (root) initialize();

function initialize() {
  const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  const rows = get("category-rows");
  const save = get<HTMLButtonElement>("category-save");
  const status = get("category-status");
  let categories: { id?: string; name: string }[] = [];
  let saved = "";
  let expectedCategories: WorkCategory[] = [];
  let categoriesRevision = 0;
  let conflicted = false;
  let conflictSnapshot: { categories: WorkCategory[]; revision: number } | undefined;
  let replacements: Record<string, string> = {};
  let saving = false;
  let uploading = false;
  let loaded = false;
  let draggedIndex: number | undefined;
  let selectedResumeUrl: string | undefined;
  const resumeFile = get<HTMLInputElement>("resume-file");
  const resumeSubmit = get<HTMLButtonElement>("resume-upload");
  const selectedPreview = get<HTMLAnchorElement>("resume-selected-preview");
  const validPdf = (file: File) => (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) && file.size > 0 && file.size <= 4 * 1024 * 1024;
  function clearSelectedPdf() {
    if (selectedResumeUrl) URL.revokeObjectURL(selectedResumeUrl);
    selectedResumeUrl = undefined; selectedPreview.removeAttribute("href"); selectedPreview.hidden = true;
  }
  function reviewSelectedPdf() {
    clearSelectedPdf();
    const file = resumeFile.files?.[0];
    resumeSubmit.disabled = !file || !validPdf(file) || uploading;
    if (!file) return;
    if (!validPdf(file)) { get("resume-status").textContent = "Choose a PDF no larger than 4 MiB."; return; }
    selectedResumeUrl = URL.createObjectURL(file);
    selectedPreview.href = selectedResumeUrl; selectedPreview.hidden = false;
    get("resume-status").textContent = "PDF selected, not published. Review it locally before publishing or replacing your résumé.";
  }
  resumeFile.addEventListener("change", reviewSelectedPdf);
  const dirty = () => loaded && JSON.stringify(categories) !== saved;
  const update = () => { save.disabled = saving || conflicted || !dirty(); get("category-reload").hidden = !conflicted; };
  const button = (name: string, label: string, action: () => void, disabled = false) => {
    const element = document.createElement("button");
    element.type = "button"; element.className = "publishing-button px-3";
    element.textContent = name; element.setAttribute("aria-label", label);
    element.disabled = disabled || saving;
    element.addEventListener("click", action);
    return element;
  };
  function render(focusIndex?: number) {
    rows.replaceChildren();
    categories.forEach((category, index) => {
      const row = document.createElement("div");
      row.className = "flex flex-wrap items-end gap-2";
      row.draggable = !saving;
      row.addEventListener("dragstart", (event) => {
        if ((event.target as HTMLElement).closest("input,button")) { event.preventDefault(); return; }
        draggedIndex = index; event.dataTransfer?.setData("text/plain", String(index));
        if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
        row.classList.add("outline", "outline-2", "outline-offset-2");
      });
      row.addEventListener("dragover", (event) => {
        if (draggedIndex !== undefined && !saving) { event.preventDefault(); if (event.dataTransfer) event.dataTransfer.dropEffect = "move"; }
      });
      row.addEventListener("drop", (event) => {
        event.preventDefault();
        if (draggedIndex === undefined || saving || draggedIndex === index) return;
        const [moved] = categories.splice(draggedIndex, 1);
        categories.splice(index, 0, moved!); draggedIndex = undefined;
        render(index); status.textContent = "Category moved. Save categories to make the new order live.";
      });
      row.addEventListener("dragend", () => {
        draggedIndex = undefined; row.classList.remove("outline", "outline-2", "outline-offset-2");
      });
      const dragLabel = document.createElement("span");
      dragLabel.className = "flex min-h-11 cursor-grab items-center px-2 text-sm";
      dragLabel.textContent = "Drag"; dragLabel.setAttribute("aria-hidden", "true");
      const label = document.createElement("label");
      label.className = "min-w-[10rem] flex-1 text-sm font-medium";
      label.textContent = `Category ${index + 1}`;
      const input = document.createElement("input");
      input.className = "publishing-field mt-2"; input.value = category.name;
      input.required = true; input.maxLength = 80; input.disabled = saving;
      input.addEventListener("input", () => { category.name = input.value; update(); status.textContent = "Unsaved category changes."; });
      label.append(input);
      const controls = document.createElement("div");
      controls.className = "flex gap-2";
      controls.append(
        button("Up", `Move category ${index + 1} up`, () => {
          [categories[index - 1], categories[index]] = [categories[index]!, categories[index - 1]!]; render(index - 1);
        }, index === 0),
        button("Down", `Move category ${index + 1} down`, () => {
          [categories[index], categories[index + 1]] = [categories[index + 1]!, categories[index]!]; render(index + 1);
        }, index === categories.length - 1),
        button("Remove", `Remove category ${index + 1}`, () => { categories.splice(index, 1); render(Math.max(0, index - 1)); }),
      );
      row.append(dragLabel, label, controls); rows.append(row);
    });
    get<HTMLButtonElement>("category-add").disabled = !loaded || saving;
    if (!categories.length && loaded) {
      const empty = document.createElement("p"); empty.className = "text-sm";
      empty.textContent = "No categories yet. Add one to organise your posts."; rows.append(empty);
    }
    const removals = get("category-removals");
    const removed = expectedCategories.filter((previous) => !categories.some((category) => category.id === previous.id));
    removals.hidden = !removed.length; removals.replaceChildren();
    removed.forEach((previous) => {
      const row = document.createElement("div"); row.className = "border border-black p-4";
      const label = document.createElement("label"); label.className = "block text-sm font-medium";
      label.textContent = `Move posts from “${previous.name}” to`;
      const select = document.createElement("select"); select.className = "publishing-field mt-2"; select.disabled = saving;
      select.id = `category-replacement-${previous.id}`; label.htmlFor = select.id;
      select.append(new Option("No replacement (only if unused)", ""));
      categories.filter((item) => item.id).forEach((item) => select.append(new Option(item.name || "Unnamed category", item.id!)));
      select.value = replacements[previous.id] || "";
      select.addEventListener("change", () => {
        if (select.value) replacements[previous.id] = select.value; else delete replacements[previous.id];
        status.textContent = "Category removal will take effect when you save categories.";
      });
      row.append(label, select);
      const note = document.createElement("p"); note.className = "mt-2 text-sm leading-relaxed";
      note.textContent = "Saving moves all affected draft and published posts, then removes this category.";
      row.append(note, button("Keep category", `Keep ${previous.name}`, () => {
        const index = expectedCategories.findIndex((item) => item.id === previous.id);
        categories.splice(Math.min(index, categories.length), 0, { ...previous }); delete replacements[previous.id]; render();
      }));
      removals.append(row);
    });
    update();
    if (focusIndex !== undefined) rows.querySelectorAll<HTMLInputElement>("input")[focusIndex]?.focus();
  }
  get("category-add").addEventListener("click", () => {
    categories.push({ name: "" }); render(categories.length - 1); status.textContent = "Unsaved category changes.";
  });
  get<HTMLFormElement>("categories-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (saving || conflicted || !dirty()) return;
    const payload = categories.map((category) => ({ ...category, name: category.name.trim() }));
    if (!payload.length) { status.textContent = "Keep at least one work category."; return; }
    if (payload.some((category) => !category.name)) { status.textContent = "Give every category a name before saving."; return; }
    saving = true; render(); status.textContent = "Saving categories…";
    try {
      const removedIds = new Set(expectedCategories.filter((previous) => !payload.some((category) => category.id === previous.id)).map((previous) => previous.id));
      const selectedReplacements = Object.fromEntries(Object.entries(replacements).filter(([removedId, replacementId]) =>
        removedIds.has(removedId) && payload.some((category) => category.id === replacementId)));
      const result = await requestPublishing<{ categories: WorkCategory[]; revision: number }>("/categories", "PUT", {
        categories: payload, revision: categoriesRevision, replacements: selectedReplacements,
      });
      categories = result.categories; expectedCategories = structuredClone(result.categories); categoriesRevision = result.revision;
      saved = JSON.stringify(categories);
      replacements = {};
      status.textContent = "Categories saved. Their order is live on the site.";
    } catch (error) {
      if (error instanceof PublishingError && error.status === 409) {
        conflicted = true;
        try { conflictSnapshot = await requestPublishing<{ categories: WorkCategory[]; revision: number }>("/categories"); } catch { /* The explicit reload action retries this read. */ }
        status.textContent = `Categories changed in another tab. Your unsaved edits are kept.${conflictSnapshot
          ? ` The current saved order is: ${conflictSnapshot.categories.map((item) => item.name).join(", ")}.`
          : ""} Reload the latest categories before making and saving changes again.`;
      } else status.textContent = `${message(error)} To remove a used category, choose a replacement for all of its draft and published posts.`;
    }
    finally { saving = false; render(); }
  });
  void requestPublishing<{ categories: WorkCategory[]; revision: number }>("/categories").then((result) => {
    categories = result.categories; expectedCategories = structuredClone(result.categories); categoriesRevision = result.revision;
    saved = JSON.stringify(categories); loaded = true;
    status.textContent = "Categories are up to date."; render();
  }).catch((error) => { status.textContent = message(error); });
  render();
  get("category-reload").addEventListener("click", async () => {
    if (dirty() && !window.confirm("Reload the latest categories and discard your unsaved category edits? Your biography and résumé are not affected.")) return;
    try {
      const latest = await requestPublishing<{ categories: WorkCategory[]; revision: number }>("/categories");
      categories = latest.categories; expectedCategories = structuredClone(latest.categories); categoriesRevision = latest.revision;
      saved = JSON.stringify(categories); replacements = {}; conflictSnapshot = undefined; conflicted = false; loaded = true;
      render(); status.textContent = "Latest categories loaded. Make your changes, then save again.";
    } catch (error) { status.textContent = message(error); }
  });
  void requestPublishing<{ hasResume: boolean }>("/resume").then((result) => {
    get("resume-state").textContent = result.hasResume ? "A résumé PDF is available." : "No résumé has been uploaded yet.";
    get("resume-preview").hidden = !result.hasResume;
    get("resume-upload").textContent = result.hasResume ? "Replace résumé" : "Publish résumé";
  }).catch((error) => { get("resume-state").textContent = message(error); });
  get<HTMLFormElement>("resume-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const fileInput = get<HTMLInputElement>("resume-file");
    const file = fileInput.files?.[0];
    if (!file || uploading) return;
    if (!validPdf(file)) {
      get("resume-status").textContent = "Choose a PDF no larger than 4 MiB."; return;
    }
    uploading = true; get<HTMLButtonElement>("resume-upload").disabled = true;
    get("resume-status").textContent = "Uploading and checking the PDF. The current résumé remains available until this succeeds.";
    try {
      const body = new FormData(); body.set("file", file);
      await requestPublishing("/resume", "POST", body);
      get("resume-status").textContent = "Résumé published. The current PDF is available to download.";
      get("resume-state").textContent = "A résumé PDF is available.";
      get<HTMLAnchorElement>("resume-preview").href = `/api/publishing/resume?v=${Date.now()}`;
      get("resume-preview").hidden = false; get("resume-upload").textContent = "Replace résumé";
      fileInput.value = ""; clearSelectedPdf();
    } catch (error) { get("resume-status").textContent = message(error); }
    finally { uploading = false; resumeSubmit.disabled = !resumeFile.files?.length; }
  });
  window.addEventListener("beforeunload", (event) => { if (dirty() || saving || uploading || selectedResumeUrl) event.preventDefault(); });
  window.addEventListener("pagehide", clearSelectedPdf);
  window.addEventListener("pageshow", (event) => { if (event.persisted && resumeFile.files?.length) reviewSelectedPdf(); });
}
