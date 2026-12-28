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
  let loaded = false;
  let draggedIndex: number | undefined;
  const review = get<HTMLDialogElement>("category-review");
  const confirm = get<HTMLButtonElement>("category-confirm");
  const cancel = review.querySelector<HTMLButtonElement>("form button");
  const reviewError = get("category-review-error");
  let reviewed: { categories: typeof categories; replacements: Record<string, string> } | undefined;
  const dirty = () => loaded && JSON.stringify(categories) !== saved;
  const update = () => { save.disabled = saving || conflicted || !dirty(); get("category-reload").hidden = !conflicted; };
  const button = (name: string, label: string, action: () => void, disabled = false) => {
    const element = document.createElement("button");
    element.type = "button"; element.className = "cms-action px-3"; element.dataset.tone = "secondary";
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
          render(index); status.textContent = "Category moved. Review the order before publishing it.";
      });
      row.addEventListener("dragend", () => {
        draggedIndex = undefined; row.classList.remove("outline", "outline-2", "outline-offset-2");
      });
      const dragLabel = document.createElement("span");
      dragLabel.className = "flex min-h-11 cursor-grab items-center px-2 text-sm";
      dragLabel.textContent = "Drag"; dragLabel.setAttribute("aria-hidden", "true");
      const field = document.createElement("div");
      field.className = "cms-field min-w-0 flex-[1_1_10rem]";
      const label = document.createElement("label"); label.className = "cms-field-label";
      label.textContent = `Category ${index + 1}`;
      const input = document.createElement("input");
      input.id = `category-name-${index}`; label.htmlFor = input.id; input.value = category.name;
      input.required = true; input.maxLength = 80; input.disabled = saving;
      input.addEventListener("input", () => { category.name = input.value; update(); if (!conflicted) status.textContent = "Unsaved category changes."; });
      field.append(label, input);
      const controls = document.createElement("div");
      controls.className = "flex flex-wrap gap-2";
      controls.append(
        button("Up", `Move category ${index + 1} up`, () => {
          [categories[index - 1], categories[index]] = [categories[index]!, categories[index - 1]!]; render(index - 1);
        }, index === 0),
        button("Down", `Move category ${index + 1} down`, () => {
          [categories[index], categories[index + 1]] = [categories[index + 1]!, categories[index]!]; render(index + 1);
        }, index === categories.length - 1),
        button("Remove", `Remove category ${index + 1}`, () => { categories.splice(index, 1); render(Math.max(0, index - 1)); }),
      );
      row.append(dragLabel, field, controls); rows.append(row);
    });
    get<HTMLButtonElement>("category-add").disabled = !loaded || saving;
    if (!categories.length && loaded) {
      const empty = document.createElement("p"); empty.className = "text-sm";
      empty.textContent = "No categories yet. Add one to organise your projects."; rows.append(empty);
    }
    const removals = get("category-removals");
    const removed = expectedCategories.filter((previous) => !categories.some((category) => category.id === previous.id));
    removals.hidden = !removed.length; removals.replaceChildren();
    removed.forEach((previous) => {
      const row = document.createElement("div"); row.className = "border border-black p-4";
      const field = document.createElement("div"); field.className = "cms-field";
      const label = document.createElement("label"); label.className = "cms-field-label";
      label.textContent = `Move projects from “${previous.name}” to`;
      const select = document.createElement("select"); select.disabled = saving;
      select.id = `category-replacement-${previous.id}`; label.htmlFor = select.id;
      select.append(new Option("No replacement (only if unused)", ""));
      categories.filter((item) => item.id).forEach((item) => select.append(new Option(item.name || "Unnamed category", item.id!)));
      select.value = replacements[previous.id] || "";
      select.addEventListener("change", () => {
        if (select.value) replacements[previous.id] = select.value; else delete replacements[previous.id];
        if (!conflicted) status.textContent = "Category removal will take effect when you publish these changes.";
      });
      field.append(label, select); row.append(field);
      const note = document.createElement("p"); note.className = "mt-2 text-sm leading-relaxed";
      note.textContent = "Publishing moves all affected draft and published projects, then removes this category.";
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
  get<HTMLFormElement>("categories-form").addEventListener("submit", event => {
    event.preventDefault();
    if (saving || conflicted || !dirty()) return;
    const payload = categories.map((category) => ({ ...category, name: category.name.trim() }));
    if (!payload.length) { status.textContent = "Keep at least one project category."; return; }
    if (payload.some((category) => !category.name)) { status.textContent = "Give every category a name before saving."; return; }
    const removed = expectedCategories.filter(previous => !payload.some(category => category.id === previous.id));
    const selectedReplacements = Object.fromEntries(Object.entries(replacements).filter(([removedId, replacementId]) =>
      removed.some(category => category.id === removedId) && payload.some(category => category.id === replacementId)));
    reviewed = { categories: payload, replacements: selectedReplacements };
    const summary = [
      `Public order: ${payload.map(category => category.name).join(", ")}.`,
      ...removed.map(category => {
        const replacement = payload.find(item => item.id && item.id === selectedReplacements[category.id]);
        return replacement ? `Remove ${category.name} and move its projects to ${replacement.name}.` : `Remove ${category.name} if no projects use it.`;
      }),
    ];
    get("category-review-summary").replaceChildren(...summary.map(text => {
      const item = document.createElement("li");
      item.textContent = text;
      return item;
    }));
    reviewError.textContent = "";
    confirm.disabled = false;
    review.showModal();
  });
  review.addEventListener("cancel", event => { if (saving) event.preventDefault(); });
  confirm.addEventListener("click", async () => {
    if (!reviewed || saving || conflicted) return;
    saving = true;
    confirm.disabled = true;
    if (cancel) cancel.disabled = true;
    render();
    status.textContent = "Publishing project categories…";
    try {
      const result = await requestPublishing<{ categories: WorkCategory[]; revision: number }>("/categories", "PUT", {
        ...reviewed, revision: categoriesRevision,
      });
      categories = result.categories; expectedCategories = structuredClone(result.categories); categoriesRevision = result.revision;
      saved = JSON.stringify(categories);
      replacements = {};
      status.textContent = "Project categories are live. Reload the editor to refresh the published project choices above.";
      review.close();
    } catch (error) {
      if (!(error instanceof PublishingError) || error.status === 409 || error.status >= 500) {
        conflicted = true;
        try { conflictSnapshot = await requestPublishing<{ categories: WorkCategory[]; revision: number }>("/categories"); } catch { /* The explicit reload action retries this read. */ }
        status.textContent = `${error instanceof PublishingError && error.status === 409 ? "Categories changed in another tab." : "Publication could not be confirmed."} Your edits are kept.${conflictSnapshot
          ? ` The current saved order is: ${conflictSnapshot.categories.map((item) => item.name).join(", ")}.`
          : ""} Reload the latest categories before trying again.`;
      } else status.textContent = message(error);
      reviewError.textContent = status.textContent;
    }
    finally {
      saving = false;
      confirm.disabled = conflicted;
      if (cancel) cancel.disabled = false;
      render();
      if (!review.open) get("category-add").focus();
    }
  });
  void requestPublishing<{ categories: WorkCategory[]; revision: number }>("/categories").then((result) => {
    categories = result.categories; expectedCategories = structuredClone(result.categories); categoriesRevision = result.revision;
    saved = JSON.stringify(categories); loaded = true;
    status.textContent = "Category changes go live only after review."; render();
  }).catch((error) => { status.textContent = message(error); });
  render();
  get("category-reload").addEventListener("click", async () => {
    if (dirty() && !window.confirm("Reload the latest categories and discard your unsaved category edits?")) return;
    try {
      const latest = await requestPublishing<{ categories: WorkCategory[]; revision: number }>("/categories");
      categories = latest.categories; expectedCategories = structuredClone(latest.categories); categoriesRevision = latest.revision;
      saved = JSON.stringify(categories); replacements = {}; conflictSnapshot = undefined; conflicted = false; loaded = true;
      render(); status.textContent = "Latest categories loaded. You can edit and review changes again.";
    } catch (error) { status.textContent = message(error); }
  });
  window.addEventListener("beforeunload", event => { if (dirty() || saving) event.preventDefault(); });
}
