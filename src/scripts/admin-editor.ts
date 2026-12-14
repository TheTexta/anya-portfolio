import { EditorState, TextSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { history, undo, redo, closeHistory } from "prosemirror-history";
import { keymap } from "prosemirror-keymap";
import { baseKeymap } from "prosemirror-commands";
import { fromEditorDocument, paragraphSchema, toEditorDocument } from "../lib/cms/editor";
import { MAX_CONTACT_STILLS, parseContact, parseDocument, type PortfolioLink, type PortfolioRecord } from "../lib/cms/content";
import { contactParts } from "../lib/cms/contact";
import { gallerySize, mountGallery } from "../lib/shared-cms/gallery";

interface InitialData {
  record: PortfolioRecord;
  frames: string[];
  automatic: { id: string; href: string; project?: string }[];
  canUpload: boolean;
  bundled: Record<string, string>;
  uploaded: Record<string, string>;
}

const root = document.querySelector<HTMLElement>("#portfolio-editor");
if (root) initialize();

function initialize() {
  const data = JSON.parse(document.querySelector("#editor-data")!.textContent!) as InitialData;
  const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  const publish = get<HTMLButtonElement>("publish");
  const add = get<HTMLButtonElement>("add-link");
  const remove = get<HTMLButtonElement>("remove-link");
  const status = get("editor-status");
  const form = get<HTMLFormElement>("link-form");
  const fields = get<HTMLFieldSetElement>("link-fields");
  const project = document.querySelector<HTMLSelectElement>("#link-project");
  const destination = get<HTMLInputElement>("link-href");
  const studyFields = document.querySelector<HTMLFieldSetElement>("#case-study-fields");
  const studySlots = [...document.querySelectorAll<HTMLElement>("[data-study-slot]")];
  const contactFields = get<HTMLFieldSetElement>("contact-fields");
  const contactMessage = get<HTMLTextAreaElement>("contact-message");
  const contactEmail = get<HTMLInputElement>("contact-email");
  const contactLinkedin = get<HTMLInputElement>("contact-linkedin");
  const resume = get<HTMLAnchorElement>("resume-preview");
  const imageChoice = get<HTMLSelectElement>("link-image");
  const imageUpload = get<HTMLInputElement>("image-upload");
  const uploadStatus = get("upload-status");
  const stillInput = get<HTMLInputElement>("stills-input");
  const stillStatus = get("stills-status");
  let publishedStills = data.record.document.contactStills ?? [];
  let stills = [...publishedStills];
  let revision = data.record.revision;
  let saved = "";
  let activeId: string | undefined;
  let busy = false;
  let uploading = false;
  let preview = false;
  let lastList = "";
  let lastMessage = "All changes published.";
  let lastAction = "text";

  const view = new EditorView(get("paragraph-input"), {
    state: EditorState.create({
      doc: toEditorDocument(data.record.document),
      plugins: [history(), keymap({ "Mod-z": undo, "Mod-Shift-z": redo, "Mod-y": redo }), keymap(baseKeymap)],
    }),
    attributes: { role: "textbox", "aria-label": "Portfolio paragraph", "aria-describedby": "paragraph-help", "aria-multiline": "false", spellcheck: "true" },
    dispatchTransaction(transaction) {
      if (transaction.docChanged && !transaction.getMeta("linkDetails")) {
        if (lastAction !== "text") transaction = closeHistory(transaction);
        lastAction = "text";
      }
      view.updateState(view.state.apply(transaction));
      refresh(transaction.docChanged && !transaction.getMeta("linkDetails"));
    },
    handlePaste(_, event) {
      const plain = event.clipboardData?.getData("text/plain");
      if (plain === undefined) return true;
      view.dispatch(view.state.tr.insertText(plain.replace(/[\r\n]+/g, " ")));
      return true;
    },
    handleDrop: () => true,
    handleKeyDown(_, event) {
      if (event.key !== "Enter") return false;
      view.dispatch(view.state.tr.insertText(" "));
      return true;
    },
  });

  function currentContact() {
    return { message: contactMessage.value, email: contactEmail.value, linkedin: contactLinkedin.value };
  }

  function renderContact() {
    const contact = currentContact();
    const preview = get("contact-preview");
    preview.replaceChildren();
    for (const part of contactParts(contact, !resume.hidden)) {
      if (!part.href) { preview.append(part.text); continue; }
      const label = document.createElement("span");
      label.className = "underline decoration-dotted underline-offset-4";
      label.textContent = part.text;
      preview.append(label);
    }
    const status = get("contact-status");
    try {
      parseContact(contact);
      status.textContent = "";
    } catch (error) {
      status.textContent = (error as Error).message;
    }
  }

  function currentDocument() {
    const doc = fromEditorDocument(view.state.doc);
    doc.caseStudies = studyFields ? studySlots.map(slot => ({
      label: slot.querySelector("input")!.value,
      slug: slot.querySelector("select")!.value || null,
    })) : data.record.document.caseStudies;
    doc.contact = currentContact();
    doc.contactStills = stills;
    return doc;
  }
  saved = JSON.stringify(currentDocument());
  function dirty() { return JSON.stringify(currentDocument()) !== saved || uploading; }

  function updateLink(link: PortfolioLink, action: string) {
    let transaction = view.state.tr.setMeta("linkDetails", true);
    if (lastAction !== action) transaction = closeHistory(transaction);
    lastAction = action;
    const mark = paragraphSchema.mark("link", { id: link.id, details: structuredClone(link) });
    view.state.doc.descendants((node, pos) => {
      if (node.isText && node.marks.some((current) => current.type.name === "link" && current.attrs.id === link.id)) {
        transaction.addMark(pos, pos + node.nodeSize, mark);
      }
    });
    view.dispatch(transaction);
  }

  function selectLink(id: string, focusField = false) {
    let from = -1;
    let to = -1;
    view.state.doc.descendants((node, pos) => {
      if (node.isText && node.marks.some((mark) => mark.attrs.id === id)) {
        if (from < 0) from = pos;
        to = pos + node.nodeSize;
      }
    });
    if (from < 0) return;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
    if (focusField) (project ?? destination).focus();
    else if (!preview) view.focus();
  }

  function selectedId(): string | undefined {
    const { $from } = view.state.selection;
    const mark = $from.marks().find((mark) => mark.type.name === "link") ||
      $from.nodeAfter?.marks.find((mark) => mark.type.name === "link");
    return mark?.attrs.id;
  }

  function imageUrl(link: PortfolioLink): string | undefined {
    if (link.image?.kind === "bundled") return data.bundled[link.image.id];
    if (link.image?.kind === "upload") return data.uploaded[link.image.id];
  }

  function refresh(forceFields = false) {
    const doc = currentDocument();
    const nextId = selectedId();
    const link = doc.links.find((link) => link.id === nextId);
    if (nextId !== activeId || forceFields) {
      activeId = nextId;
      if (link) {
        form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("[data-field]").forEach((input) => {
          input.value = link[input.dataset.field as "href" | "title" | "summary" | "imageAlt"];
        });
        imageChoice.value = link.image?.kind === "bundled" ? link.image.id : link.image ? "upload" : "none";
        uploadStatus.textContent = "";
      }
    }
    form.hidden = !link;
    get("link-empty").hidden = Boolean(link);
    get("selected-preview").hidden = !link;
    if (link) {
      if (project && (forceFields || document.activeElement !== destination)) {
        const original = data.automatic.find(item => item.id === link.id);
        const auto = project.querySelector<HTMLOptionElement>('option[value="auto"]')!;
        auto.hidden = !original;
        const latest = original?.project && Array.from(project.options).find(option => option.value === original.project);
        auto.textContent = latest ? `Newest: ${latest.text}` : "No project published yet";
        project.value = original?.href === link.href ? "auto"
          : link.href.startsWith(`${location.origin}/work/`) ? link.href.slice(location.origin.length) : "";
        if (project.selectedIndex < 0) project.value = "";
        get("link-auto").hidden = project.value !== "auto";
        destination.parentElement!.hidden = Boolean(project.value);
      }
      get("linked-words").textContent = doc.segments.filter((segment) => segment.linkId === link.id).map((segment) => segment.text).join(" … ");
      get("selected-title").textContent = link.title || "Preview title";
      get("selected-summary").textContent = link.summary;
      const image = get<HTMLImageElement>("selected-image");
      const src = imageUrl(link);
      if (src && image.getAttribute("src") !== src) image.src = src;
      if (!src) image.removeAttribute("src");
      image.alt = link.imageAlt;
      image.hidden = !src;
      get("image-alt-label").hidden = !link.image;
      get<HTMLInputElement>("link-image-alt").required = Boolean(link.image);
    }
    add.disabled = busy || uploading || view.state.selection.empty;
    remove.disabled = busy || uploading || !link;
    get<HTMLButtonElement>("undo").disabled = busy || uploading || !undo(view.state);
    get<HTMLButtonElement>("redo").disabled = busy || uploading || !redo(view.state);
    fields.disabled = busy || uploading;
    if (studyFields) studyFields.disabled = busy;
    contactFields.disabled = busy;
    imageUpload.disabled = busy || uploading || !data.canUpload;
    let valid = true;
    let validation = "";
    try { parseDocument(doc); } catch (error) { valid = false; validation = (error as Error).message; }
    publish.disabled = busy || uploading || !valid || !dirty();
    get("publish-label").setAttribute("aria-hidden", String(busy));
    get("publish-pending").setAttribute("aria-hidden", String(!busy));
    publish.setAttribute("aria-busy", String(busy));
    if (studyFields) get("case-study-status").textContent = validation || (dirty() ? "Unpublished changes." : "");
    status.textContent = busy ? "Publishing…" : uploading ? "Uploading image. Live portfolio unchanged."
      : !valid ? validation : dirty() ? "Unpublished changes." : lastMessage;
    const list = JSON.stringify(doc.segments.map((segment) => [segment.text, segment.linkId]));
    if (list !== lastList || forceFields) {
      lastList = list;
      const listEl = get("link-list");
      listEl.replaceChildren();
      for (const link of doc.links) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = doc.segments.filter((segment) => segment.linkId === link.id).map((segment) => segment.text).join(" … ");
        button.className = "min-h-11 max-w-full cursor-pointer break-words border border-black px-3 py-2 text-left text-sm underline decoration-dotted underline-offset-4 hover:bg-black hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2";
        button.addEventListener("click", () => { if (!busy && !uploading) selectLink(link.id, true); });
        listEl.append(button);
      }
      if (!doc.links.length) listEl.textContent = "No links yet. Select a phrase above to add one.";
    }
    if (preview) renderPreview();
  }

  function renderPreview() {
    const copy = get("preview-copy");
    copy.replaceChildren();
    for (const segment of currentDocument().segments) {
      if (!segment.linkId) { copy.append(document.createTextNode(segment.text)); continue; }
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = segment.text;
      button.className = "cursor-pointer text-inherit underline decoration-dotted decoration-1 underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-4";
      button.addEventListener("click", () => selectLink(segment.linkId!));
      copy.append(button);
    }
  }

  add.addEventListener("click", () => {
    const { from, to, empty } = view.state.selection;
    if (empty || busy || uploading) return;
    const id = crypto.randomUUID();
    const details: PortfolioLink = { id, href: "", title: view.state.doc.textBetween(from, to).slice(0, 160), summary: "", image: null, imageAlt: "" };
    lastAction = "text";
    view.dispatch(closeHistory(view.state.tr.addMark(from, to, paragraphSchema.mark("link", { id, details }))));
    (project ?? destination).focus();
  });
  remove.addEventListener("click", () => {
    if (!activeId || busy || uploading) return;
    const transaction = view.state.tr;
    view.state.doc.descendants((node, pos) => {
      for (const mark of node.marks) if (mark.type.name === "link" && mark.attrs.id === activeId) transaction.removeMark(pos, pos + node.nodeSize, mark);
    });
    view.dispatch(transaction);
    view.focus();
  });
  get("undo").addEventListener("click", () => { undo(view.state, view.dispatch); view.focus(); });
  get("redo").addEventListener("click", () => { redo(view.state, view.dispatch); view.focus(); });
  studyFields?.addEventListener("input", () => refresh());
  contactFields.addEventListener("input", () => { renderContact(); refresh(); });
  new MutationObserver(renderContact).observe(resume, { attributes: true, attributeFilter: ["hidden"] });
  renderContact();
  project?.addEventListener("change", () => {
    if (!activeId) return;
    const link = currentDocument().links.find(link => link.id === activeId)!;
    const href = project.value === "auto" ? data.automatic.find(item => item.id === activeId)!.href
      : project.value ? new URL(project.value, location.origin).href : "";
    updateLink({ ...link, href }, `project:${activeId}`);
    destination.value = href;
    if (!href) destination.focus();
  });
  form.addEventListener("submit", (event) => event.preventDefault());
  form.addEventListener("input", (event) => {
    const input = event.target as HTMLInputElement;
    if (!activeId || !input.dataset.field) return;
    const link = currentDocument().links.find((link) => link.id === activeId)!;
    updateLink({ ...link, [input.dataset.field]: input.value }, `field:${activeId}:${input.dataset.field}`);
  });
  imageChoice.addEventListener("change", () => {
    if (!activeId) return;
    const link = currentDocument().links.find((link) => link.id === activeId)!;
    let details = link;
    if (imageChoice.value === "none") details = { ...link, image: null, imageAlt: "" };
    else if (imageChoice.value === "tvm" || imageChoice.value === "post-credits") {
      details = { ...link, image: { kind: "bundled", id: imageChoice.value },
        imageAlt: imageChoice.value === "tvm" ? "TVM logo" : "Post-Credits magazine cover" };
    }
    updateLink(details, "image");
    refresh(true);
  });
  function validImage(file: File) {
    return ["image/jpeg", "image/png", "image/webp"].includes(file.type) && file.size > 0 && file.size <= 5 * 1024 * 1024;
  }

  async function uploadImage(file: File) {
    const started = await requestJson<{ id: string; url: string }>("/api/admin/uploads", { type: file.type, size: file.size });
    const uploaded = await fetch(started.url, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
    if (!uploaded.ok) throw new Error("Image transfer failed. Check your connection and upload again.");
    const finished = await requestJson<{ id: string }>(`/api/admin/uploads/${started.id}`, {});
    data.uploaded[finished.id] = `/api/admin/uploads/${finished.id}`;
    return finished.id;
  }

  const gallery = get("stills-list");
  const hoverFrame = gallery.querySelector<HTMLElement>(".cms-gallery-frame")!;
  mountGallery(gallery, hoverFrame);
  function renderStills(message = "") {
    const changed = JSON.stringify(stills) !== JSON.stringify(publishedStills);
    const custom = stills.length > 0;
    const sources = custom ? stills.map(id => data.uploaded[id]!) : data.frames;
    get("stills-count").textContent = stills.length
      ? `${stills.length} of ${MAX_CONTACT_STILLS} custom stills` : `Film frames from published projects (${sources.length})`;
    get("stills-clear").hidden = !stills.length;
    get("stills-reset").hidden = !changed;
    stillInput.disabled = !data.canUpload || stills.length >= MAX_CONTACT_STILLS;
    stillStatus.textContent = message || (changed ? "Unpublished changes." : "");
    hoverFrame.removeAttribute("data-visible");
    gallery.replaceChildren(hoverFrame, ...sources.map((src, i) => {
      const item = document.createElement("div");
      item.className = "cms-gallery-item";
      // Show the actual Contact crop, even when the original is portrait.
      item.style.setProperty("--cms-ratio", String(gallerySize(16, 9)!["--cms-ratio"]));
      const thumbnail = document.createElement("span");
      thumbnail.className = "cms-thumbnail";
      const image = new Image();
      image.alt = "";
      image.loading = "lazy";
      image.style.objectFit = "cover";
      image.addEventListener("error", () => {
        const unavailable = document.createElement("span");
        unavailable.className = "cms-gallery-error";
        unavailable.textContent = "Preview unavailable";
        image.hidden = true;
        thumbnail.append(unavailable);
      });
      image.src = src;
      thumbnail.append(image);
      item.append(thumbnail);
      if (!custom) return item;
      const removeStill = document.createElement("button");
      removeStill.type = "button";
      removeStill.className = "cms-link min-h-11 text-sm";
      removeStill.textContent = "Remove";
      removeStill.setAttribute("aria-label", `Remove contact still ${i + 1}`);
      removeStill.addEventListener("click", () => {
        stills.splice(i, 1);
        renderStills();
        refresh();
        (gallery.querySelectorAll("button")[Math.min(i, stills.length - 1)] ?? stillInput).focus();
      });
      item.append(removeStill);
      return item;
    }));
  }
  get("stills-clear").addEventListener("click", () => {
    stills = [];
    renderStills();
    refresh();
  });
  get("stills-reset").addEventListener("click", () => {
    stills = [...publishedStills];
    renderStills();
    refresh();
  });
  stillInput.addEventListener("change", async () => {
    const files = Array.from(stillInput.files ?? []);
    stillInput.value = "";
    if (!files.length || busy || uploading) return;
    if (files.length + stills.length > MAX_CONTACT_STILLS) {
      stillStatus.textContent = `Choose up to ${MAX_CONTACT_STILLS - stills.length} more images.`;
      return;
    }
    if (!files.every(validImage)) {
      stillStatus.textContent = "Choose JPEG, PNG or WebP files up to 5 MiB each. No files were uploaded.";
      return;
    }
    uploading = true;
    refresh();
    let message = "";
    for (const [i, file] of files.entries()) {
      stillStatus.textContent = `Uploading and checking still ${i + 1} of ${files.length}…`;
      try {
        stills.push(await uploadImage(file));
      } catch (error) {
        message = `Stopped at ${file.name}. ${(error as Error).message} Earlier stills are kept.`;
        break;
      }
    }
    uploading = false;
    renderStills(message);
    refresh();
  });
  renderStills();

  imageUpload.addEventListener("change", async () => {
    const file = imageUpload.files?.[0];
    const id = activeId;
    if (!file || !id) return;
    if (!validImage(file)) {
      uploadStatus.textContent = "Choose a JPEG, PNG, or WebP image no larger than 5 MB.";
      imageUpload.value = "";
      return;
    }
    uploading = true;
    view.setProps({ editable: () => false });
    refresh();
    uploadStatus.textContent = "Uploading and checking image…";
    try {
      const imageId = await uploadImage(file);
      const link = currentDocument().links.find((link) => link.id === id)!;
      // Existing alt text is retained when replacing an image; a new image requires it.
      uploading = false;
      updateLink({ ...link, image: { kind: "upload", id: imageId } }, "image-upload");
      refresh(true);
      uploadStatus.textContent = "Image ready. Check its description, then publish to make it public.";
    } catch (error) {
      uploading = false;
      refresh();
      uploadStatus.textContent = (error as Error).message;
    } finally {
      view.setProps({ editable: () => !busy });
      imageUpload.value = "";
    }
  });
  get("toggle-preview").addEventListener("click", () => {
    preview = !preview;
    get("edit-surface").hidden = preview;
    get("paragraph-preview").hidden = !preview;
    get("toggle-preview").setAttribute("aria-pressed", String(preview));
    get("toggle-preview").textContent = preview ? "Back to editing" : "Preview paragraph";
    if (preview) renderPreview();
  });
  publish.addEventListener("click", async () => {
    if (busy || uploading || publish.disabled) return;
    const document = parseDocument(currentDocument());
    busy = true;
    view.setProps({ editable: () => false });
    refresh();
    try {
      const result = await requestJson<{ revision: number }>("/api/admin/content", { document, revision });
      revision = result.revision;
      publishedStills = [...stills];
      renderStills();
      saved = JSON.stringify(currentDocument());
      lastMessage = "Published.";
      busy = false;
      refresh();
    } catch (error) {
      busy = false;
      refresh();
      status.textContent = (error as Error).message;
    } finally { view.setProps({ editable: () => true }); }
  });
  window.addEventListener("beforeunload", (event) => {
    if (dirty() || busy) event.preventDefault();
  });
  refresh();
}

async function requestJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(response.status === 401
    ? "Your session has ended. Keep this tab open, sign in at /admin in another tab, then try again."
    : data.error || "The request failed. Your edits are still here. Try again.");
  return data;
}
