import { EditorState, TextSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { history, undo, redo, closeHistory } from "prosemirror-history";
import { keymap } from "prosemirror-keymap";
import { baseKeymap } from "prosemirror-commands";
import { fromEditorDocument, paragraphSchema, toEditorDocument } from "../lib/cms/editor";
import { automaticBiographyUrl, biographyDestination, type WorkIndex } from "../lib/cms/biography-links";
import type { PortfolioDocument, PortfolioLink } from "../lib/cms/content";
import { byId } from "./homepage-dom";

export function mountBiography(initial: PortfolioDocument, index: WorkIndex | null, changed: () => void) {
  const groups = index?.categories ?? [];
  const projects = groups.flatMap(group => group.posts);
  const select = byId<HTMLSelectElement>("link-project");
  const custom = byId<HTMLInputElement>("link-href");
  const list = byId("link-list");
  const form = byId<HTMLFormElement>("link-form");
  const add = byId<HTMLButtonElement>("add-link");
  const undoButton = byId<HTMLButtonElement>("undo");
  const redoButton = byId<HTMLButtonElement>("redo");
  const automaticOptions = byId("link-automatic-options");
  const pinnedOptions = byId("link-pinned-options");
  automaticOptions.replaceChildren(...groups.map(group => new Option(`Newest in ${group.name} (automatic)`, `category:${group.id}`)));
  pinnedOptions.replaceChildren(...projects.map(project => new Option(project.title, `project:${project.slug}`)));
  automaticOptions.hidden = !groups.length;
  pinnedOptions.hidden = !projects.length;
  const unavailable = new Option();
  let activeId: string | undefined;
  let renderedLinks = "";
  let lastAction = "text";

  function state(doc: PortfolioDocument) {
    return EditorState.create({
      doc: toEditorDocument(doc),
      plugins: [history(), keymap({ "Mod-z": undo, "Mod-Shift-z": redo, "Mod-y": redo }), keymap(baseKeymap)],
    });
  }

  const view = new EditorView(byId("paragraph-input"), {
    state: state(initial),
    attributes: { role: "textbox", "aria-label": "Biography", "aria-describedby": "paragraph-help", "aria-multiline": "false", spellcheck: "true" },
    dispatchTransaction(transaction) {
      if (transaction.docChanged && !transaction.getMeta("linkDetails")) {
        if (lastAction !== "text") transaction = closeHistory(transaction);
        lastAction = "text";
      }
      view.updateState(view.state.apply(transaction));
      refresh();
      if (transaction.docChanged) changed();
    },
    handlePaste(_, event) {
      const plain = event.clipboardData?.getData("text/plain");
      if (plain) view.dispatch(view.state.tr.insertText(plain.replace(/[\r\n]+/g, " ")));
      return true;
    },
    handleDrop: () => true,
    handleKeyDown(_, event) {
      if (event.key !== "Enter") return false;
      view.dispatch(view.state.tr.insertText(" "));
      return true;
    },
  });

  function selectLink(id: string) {
    let from = -1;
    let to = -1;
    view.state.doc.descendants((node, pos) => {
      if (from >= 0 || !node.isText || !node.marks.some(mark => mark.attrs.id === id)) return;
      from = pos;
      to = pos + node.nodeSize;
    });
    if (from < 0) return;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
    select.focus();
  }

  function selectedId(): string | undefined {
    const { $from, empty } = view.state.selection;
    const after = $from.nodeAfter?.marks.find(mark => mark.type.name === "link");
    const at = $from.marks().find(mark => mark.type.name === "link");
    return (empty ? at ?? after : after ?? at)?.attrs.id;
  }

  function read() { return fromEditorDocument(view.state.doc); }

  function refresh() {
    const doc = read();
    const phrases = doc.links.map(link => [link.id, doc.segments.filter(segment => segment.linkId === link.id).map(segment => segment.text).join(" … ")] as const);
    if (JSON.stringify(phrases) !== renderedLinks) {
      renderedLinks = JSON.stringify(phrases);
      list.replaceChildren(...phrases.map(([id, phrase]) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "cms-action max-w-full whitespace-normal text-left wrap-anywhere normal-case";
        button.dataset.tone = "secondary";
        button.textContent = phrase;
        button.addEventListener("click", () => selectLink(id));
        return button;
      }));
      if (!phrases.length) list.textContent = "No links yet.";
    }
    activeId = selectedId();
    const link = doc.links.find(item => item.id === activeId);
    form.hidden = !link;
    byId("link-empty").hidden = Boolean(link);
    if (link) {
      byId("linked-words").textContent = phrases.find(([id]) => id === link.id)?.[1] ?? "";
      const destination = biographyDestination(link, location.origin);
      const value = destination.kind === "automatic" ? `category:${destination.categoryId}`
        : destination.kind === "project" ? `project:${destination.slug}` : "";
      if (unavailable.value !== value) unavailable.remove();
      const option = [...select.options].find(item => item.value === value && item !== unavailable);
      if (!option) {
        unavailable.value = value;
        unavailable.textContent = destination.kind === "automatic" ? "Saved automatic category" : "Saved project";
        if (!unavailable.isConnected) select.append(unavailable);
      }
      select.value = value;
      custom.closest("label")?.toggleAttribute("hidden", destination.kind !== "custom");
      if (destination.kind === "custom" && custom.value !== destination.href) custom.value = destination.href;

      let status = "";
      if (destination.kind === "automatic") {
        const group = groups.find(item => item.id === destination.categoryId);
        const first = group?.posts[0];
        status = first ? `Currently follows ${first.title}. It updates when a newer project is published.`
          : index ? "No published project in this category. The phrase appears as plain text."
          : "Couldn’t check the category. The saved destination is kept.";
      } else if (destination.kind === "project") {
        status = !index ? "Couldn’t check the project. The saved destination is kept."
          : projects.some(project => project.slug === destination.slug) ? "This phrase stays linked to the selected project."
          : "This project is not published. The phrase appears as plain text until it is published.";
      } else if (!index) {
        status = "Couldn’t load published projects. You can still enter a custom URL.";
      }
      const statusElement = byId("link-destination-status");
      if (statusElement.textContent !== status) statusElement.textContent = status;
    }
    add.disabled = view.state.selection.empty;
    undoButton.disabled = !undo(view.state);
    redoButton.disabled = !redo(view.state);
  }

  function setDestination(href: string, action: string) {
    const link = read().links.find(item => item.id === activeId);
    if (!link || link.href === href) return;
    let transaction = view.state.tr.setMeta("linkDetails", true);
    if (action !== lastAction) transaction = closeHistory(transaction);
    lastAction = action;
    const mark = paragraphSchema.mark("link", { id: link.id, details: { ...link, href } });
    view.state.doc.descendants((node, pos) => {
      if (node.isText && node.marks.some(current => current.attrs.id === link.id)) {
        transaction.addMark(pos, pos + node.nodeSize, mark);
      }
    });
    view.dispatch(transaction);
  }

  add.addEventListener("click", () => {
    const { from, to, empty } = view.state.selection;
    if (empty) return;
    const title = view.state.doc.textBetween(from, to).trim().slice(0, 160);
    if (!title) return;
    const id = crypto.randomUUID();
    const details: PortfolioLink = { id, href: "", title, summary: "", image: null, imageAlt: "" };
    view.dispatch(closeHistory(view.state.tr.addMark(from, to, paragraphSchema.mark("link", { id, details }))));
    custom.focus();
  });
  byId("remove-link").addEventListener("click", () => {
    const transaction = closeHistory(view.state.tr);
    view.state.doc.descendants((node, pos) => {
      for (const mark of node.marks) {
        if (mark.attrs.id === activeId) transaction.removeMark(pos, pos + node.nodeSize, mark);
      }
    });
    view.dispatch(transaction);
    view.focus();
  });
  select.addEventListener("change", () => {
    const [kind, id] = select.value.split(":");
    const href = kind === "category" && id ? automaticBiographyUrl(id)
      : kind === "project" && id ? new URL(`/work/${id}`, location.origin).href : "";
    setDestination(href, `type:${activeId}`);
    if (!href) custom.focus();
  });
  custom.addEventListener("input", () => setDestination(custom.value, `url:${activeId}`));
  form.addEventListener("submit", event => event.preventDefault());
  undoButton.addEventListener("click", () => { undo(view.state, view.dispatch); view.focus(); });
  redoButton.addEventListener("click", () => { redo(view.state, view.dispatch); view.focus(); });
  refresh();
  return {
    read,
    load(doc: PortfolioDocument) {
      lastAction = "text";
      view.updateState(state(doc));
      refresh();
    },
  };
}
