import {
  BlockNoteEditor, BlockNoteSchema, createBlockSpec, createHeadingBlockSpec, createParagraphBlockSpec, filterSuggestionItems,
} from "@blocknote/core";
import { SuggestionMenu } from "@blocknote/core/extensions";
import "@blocknote/core/style.css";
import { attachVideoPlayback } from "../lib/video-playback";
import { message, requestPublishing, safeLink, type WorkBlock, type WorkCategory, type WorkPost } from "./publishing-api";
import { fromBodyBlocks, textToInline, toBodyBlocks, type BodyBlock } from "./publishing-blocks";
import { VideoUploads, videoContentType, type VideoState } from "./publishing-videos";

const imageSpec = createBlockSpec({
  type: "image",
  propSchema: { assetId: { default: "" }, url: { default: "" }, alt: { default: "" }, caption: { default: "" } },
  content: "none",
}, {
  render(block, editor) {
    const figure = document.createElement("figure");
    figure.contentEditable = "false"; figure.tabIndex = 0;
    figure.setAttribute("aria-label", block.props.alt || "Image block. Add an image description below.");
    if (block.props.url) {
      const image = document.createElement("img"); image.src = block.props.url; image.alt = block.props.alt; figure.append(image);
    } else {
      const missing = document.createElement("p"); missing.textContent = "Image preview unavailable."; figure.append(missing);
    }
    if (block.props.caption) { const caption = document.createElement("figcaption"); caption.textContent = block.props.caption; figure.append(caption); }
    const select = () => editor.setTextCursorPosition(block.id);
    figure.addEventListener("click", select); figure.addEventListener("focus", select);
    return { dom: figure };
  },
})();
const videoSpec = createBlockSpec({
  type: "video",
  propSchema: { videoId: { default: "" }, playbackUrl: { default: "" }, posterUrl: { default: "" }, caption: { default: "" } },
  content: "none",
}, {
  render(block, editor) {
    const figure = document.createElement("figure"); figure.contentEditable = "false"; figure.tabIndex = 0;
    figure.className = "border border-black p-4"; figure.setAttribute("aria-label", "Video block");
    if (block.props.posterUrl) {
      const poster = document.createElement("img"); poster.src = block.props.posterUrl; poster.alt = ""; figure.append(poster);
    }
    const label = document.createElement("p"); label.className = "text-sm";
    label.textContent = "Video";
    figure.append(label);
    if (block.props.caption) { const caption = document.createElement("figcaption"); caption.textContent = block.props.caption; figure.append(caption); }
    const select = () => editor.setTextCursorPosition(block.id);
    figure.addEventListener("click", select); figure.addEventListener("focus", select);
    return { dom: figure };
  },
})();
const schema = BlockNoteSchema.create({
  blockSpecs: {
    paragraph: createParagraphBlockSpec(),
    heading: createHeadingBlockSpec({ levels: [2], defaultLevel: 2, allowToggleHeadings: false }),
    image: imageSpec,
    video: videoSpec,
  },
  styleSpecs: {},
});
type BodyEditor = BlockNoteEditor<typeof schema.blockSchema, typeof schema.inlineContentSchema, typeof schema.styleSchema>;
type PartialBodyBlock = Parameters<BodyEditor["insertBlocks"]>[0][number];
type InsertionPoint = { id: string; replaceEmpty: boolean };
type VideoPolicy = { maxBytes: number; contentTypes: string[]; maxDurationSeconds?: number };

const root = document.getElementById("publishing-editor");
if (root) initialize(root);

function initialize(root: HTMLElement) {
  const id = root.dataset.postId!;
  const path = `/posts/${encodeURIComponent(id)}`;
  const get = <T extends HTMLElement = HTMLElement>(name: string) => document.getElementById(name) as T;
  const title = get<HTMLInputElement>("post-title");
  const category = get<HTMLSelectElement>("post-category");
  const status = get("post-status");
  const saveButton = get<HTMLButtonElement>("post-save");
  const publishButton = get<HTMLButtonElement>("post-publish");
  const unpublishButton = get<HTMLButtonElement>("post-unpublish");
  const previewButton = get<HTMLButtonElement>("post-preview-toggle");
  let post: WorkPost;
  let categories: WorkCategory[] = [];
  let editor: BodyEditor;
  let saved = "";
  let busy = false;
  let ready = false;
  let preview = false;
  let imageUploading = false;
  let mediaKind: "image" | "video" = "image";
  let resumeVideoId: string | undefined;
  let selectedBlockId: string | undefined;
  let mediaBlockId: string | undefined;
  let previewCleanups: (() => void)[] = [];
  let previewVideoUpdates = new Map<string, (state: Pick<VideoState, "playbackUrl" | "posterUrl">) => void>();
  let videoPolicy: VideoPolicy | undefined;
  let mediaPanelRequest = 0;
  let mediaInsertion: InsertionPoint | undefined;
  let lastMessage = "";
  let successMessage = false;
  let closeCommands = () => {};
  let destroyCommands = () => {};
  let linkSelection: ReturnType<BodyEditor["prosemirrorState"]["selection"]["getBookmark"]> | undefined;
  let linkDocument: BodyEditor["prosemirrorState"]["doc"] | undefined;
  let attachedVideoIds = new Set<string>();

  const videos = new VideoUploads(id, get("video-job-list"), updateVideo,
    (videoId) => { insert({ type: "video", props: { videoId } }); },
    (videoId) => {
      const blocks = editor?.document.filter((block) => block.type === "video" && block.props.videoId === videoId) || [];
      if (blocks.length) editor.removeBlocks(blocks.map((block) => block.id));
    },
    (videoId) => openMedia("video", videoId), refresh);

  function showStatus(value: string) {
    lastMessage = value; successMessage = false; status.textContent = value; status.hidden = !value;
  }
  function mediaStatus(value: string) {
    const element = get("media-upload-status"); element.textContent = value; element.hidden = !value;
  }
  function bodyBlocks() {
    return fromBodyBlocks(editor.document as BodyBlock[]).filter((block) => !(block.type === "paragraph" || block.type === "heading") || block.text.trim());
  }
  function payload() {
    const blocks: WorkBlock[] = bodyBlocks().map((block) => {
      if (block.type === "image") {
        const { url: _url, ...stored } = block; return stored;
      }
      if (block.type === "video") {
        const { playbackUrl: _playback, posterUrl: _poster, ...stored } = block; return stored;
      }
      return block;
    });
    return { title: title.value.trim(), categoryId: category.value || null, blocks };
  }
  function dirty() { return ready && JSON.stringify(payload()) !== saved; }
  function canPublish() {
    if (!ready || !title.value.trim() || !category.value || imageUploading) return false;
    return payload().blocks.every((block) => block.type !== "video" || ["ready", "published"].includes(videos.state(block.videoId) || ""));
  }
  function refresh() {
    if (!ready) return;
    const currentVideoIds = new Set(payload().blocks.flatMap((block) => block.type === "video" ? [block.videoId] : []));
    for (const videoId of attachedVideoIds) if (!currentVideoIds.has(videoId)) videos.detach(videoId);
    attachedVideoIds = currentVideoIds;
    const changed = dirty();
    const blocked = busy || imageUploading;
    saveButton.disabled = blocked || !changed || !title.value.trim() || !category.value;
    publishButton.disabled = blocked || !canPublish();
    unpublishButton.disabled = blocked;
    unpublishButton.hidden = post.status !== "published";
    publishButton.textContent = busy ? "Please wait…" : post.status === "published" ? "Update published post" : "Publish";
    previewButton.disabled = busy;
    title.disabled = busy; category.disabled = busy;
    editor.isEditable = !busy;
    get("post-state").textContent = `${post.status === "published" ? "Published" : "Draft"}${changed ? " · Unsaved changes" : " · Saved"}`;
    const feedback = busy ? "Saving…" : (changed && successMessage ? "" : lastMessage) || (!category.value ? "Choose a category to save or publish." : "");
    status.textContent = feedback; status.hidden = !feedback;
    get("body-toolbar").querySelectorAll<HTMLButtonElement>("button").forEach((button) => {
      button.disabled = busy || (imageUploading && (button.id === "block-image" || button.id === "block-video"));
    });
    updateSelection();
  }
  function updateSelection() {
    if (!editor || !ready) return;
    const current = editor.getTextCursorPosition().block;
    selectedBlockId = current.id;
    const index = editor.document.findIndex((block) => block.id === current.id);
    get("block-current").textContent = `Block ${index >= 0 ? index + 1 : ""}: ${current.type}`;
    get<HTMLButtonElement>("block-up").disabled = busy || index <= 0;
    get<HTMLButtonElement>("block-down").disabled = busy || index < 0 || index === editor.document.length - 1;
    get<HTMLButtonElement>("block-remove").disabled = busy;
    const media = current.type === "image" || current.type === "video";
    get("media-details").hidden = !media;
    if (media) {
      const alt = get<HTMLInputElement>("media-alt");
      const caption = get<HTMLTextAreaElement>("media-caption");
      if (mediaBlockId !== current.id || document.activeElement !== caption) caption.value = current.props.caption;
      if (current.type === "image" && (mediaBlockId !== current.id || document.activeElement !== alt)) alt.value = current.props.alt;
      get("media-alt-row").hidden = current.type !== "image";
      alt.disabled = busy; caption.disabled = busy; mediaBlockId = current.id;
    } else mediaBlockId = undefined;
  }
  function updateVideo(state: Pick<VideoState, "id" | "status" | "playbackUrl" | "posterUrl">) {
    if (!editor || !ready) return;
    const existing = editor.document.find((block) => block.type === "video" && block.props.videoId === state.id);
    if (!existing) return;
    if (existing.type === "video" && (state.playbackUrl || state.posterUrl)) {
      const props = {
        ...(state.playbackUrl ? { playbackUrl: state.playbackUrl } : {}),
        ...(state.posterUrl ? { posterUrl: state.posterUrl } : {}),
      };
      if ((props.playbackUrl && props.playbackUrl !== existing.props.playbackUrl) || (props.posterUrl && props.posterUrl !== existing.props.posterUrl)) {
        editor.updateBlock(existing.id, { type: "video", props });
      }
    }
    previewVideoUpdates.get(state.id)?.(state);
    refresh();
  }
  function insert(block: PartialBodyBlock) {
    const current = editor.getTextCursorPosition().block;
    const inserted = editor.insertBlocks([block], current.id, "after")[0]!;
    editor.setTextCursorPosition(inserted.id, "end"); editor.focus(); refresh();
    return inserted;
  }
  function insertionPoint(replaceEmpty = false): InsertionPoint {
    return { id: editor.getTextCursorPosition().block.id, replaceEmpty };
  }
  function insertMedia(block: PartialBodyBlock, point: InsertionPoint) {
    const anchor = editor.getBlock(point.id);
    if (!anchor) throw new Error("The insertion block was removed. Choose Add image or Add video again at the new position.");
    // A slash-only paragraph becomes the media block; never leave its empty query block behind.
    const replace = point.replaceEmpty && (anchor.type === "paragraph" || anchor.type === "heading")
      && !anchor.content.length && !anchor.children.length;
    const inserted = replace
      ? editor.replaceBlocks([anchor.id], [{ ...block, id: anchor.id }]).insertedBlocks[0]!
      : editor.insertBlocks([block], anchor.id, "after")[0]!;
    refresh();
    return inserted;
  }
  function installCommands() {
    const suggestions = editor.getExtension(SuggestionMenu)!;
    const menu = get("block-command-menu");
    const input = editor.domElement!;
    const commands = [
      { title: "Paragraph", type: "paragraph", aliases: ["text"] },
      { title: "Heading (H2)", type: "heading", aliases: ["heading", "h2"] },
      { title: "Image", type: "image", aliases: ["photo", "picture"] },
      { title: "Video", type: "video", aliases: ["film"] },
    ] as const;
    let items = [...commands] as (typeof commands)[number][];
    let active = 0;
    let query = "";
    function highlight() {
      menu.querySelectorAll("button").forEach((button, index) => button.setAttribute("aria-selected", String(index === active)));
      if (items.length) input.setAttribute("aria-activedescendant", `block-command-${items[active]!.type}`);
      else input.removeAttribute("aria-activedescendant");
    }
    function position() {
      const state = suggestions.store.state;
      if (!state?.show || menu.hidden) return;
      const viewportHeight = window.visualViewport?.height || innerHeight;
      const below = state.referencePos.bottom + 6;
      menu.style.left = `${Math.max(8, Math.min(state.referencePos.left, innerWidth - menu.offsetWidth - 8))}px`;
      menu.style.top = `${Math.max(8, below + menu.offsetHeight <= viewportHeight - 8 ? below : state.referencePos.top - menu.offsetHeight - 6)}px`;
    }
    closeCommands = () => {
      suggestions.closeMenu(); menu.hidden = true;
      input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant");
    };
    function choose(index: number) {
      const command = items[index];
      if (!command || busy || (imageUploading && (command.type === "image" || command.type === "video"))) return;
      const point = insertionPoint(true);
      // BlockNote 0.57 clearQuery dispatches its own TipTap chain; do not nest it in transact.
      suggestions.clearQuery(); closeCommands();
      if (command.type === "paragraph" || command.type === "heading") {
        editor.updateBlock(point.id, command.type === "heading" ? { type: "heading", props: { level: 2 } } : { type: "paragraph" });
        editor.setTextCursorPosition(point.id, "end");
      }
      if (command.type === "image" || command.type === "video") void openMedia(command.type, undefined, point);
      else editor.focus();
    }
    suggestions.addSuggestionMenu({
      triggerCharacter: "/",
      shouldOpen: () => ready && !busy && ["paragraph", "heading"].includes(editor.getTextCursorPosition().block.type),
    });
    input.setAttribute("aria-controls", menu.id); input.setAttribute("aria-haspopup", "listbox");
    input.setAttribute("aria-autocomplete", "list"); input.setAttribute("aria-expanded", "false");
    const unsubscribe = suggestions.store.subscribe(({ currentVal: state }) => {
      if (!state?.show || state.triggerCharacter !== "/" || busy) {
        menu.hidden = true; input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); return;
      }
      if (menu.hidden || query !== state.query) active = 0;
      query = state.query; items = filterSuggestionItems([...commands], query.trim());
      menu.replaceChildren();
      items.forEach((command, index) => {
        const option = document.createElement("button"); option.type = "button"; option.tabIndex = -1;
        option.id = `block-command-${command.type}`; option.setAttribute("role", "option"); option.textContent = command.title;
        option.disabled = imageUploading && (command.type === "image" || command.type === "video");
        option.addEventListener("click", () => choose(index)); menu.append(option);
      });
      if (!items.length) { const note = document.createElement("p"); note.setAttribute("role", "status"); note.textContent = "No matching blocks"; menu.append(note); }
      menu.hidden = false; input.setAttribute("aria-expanded", "true"); highlight(); position();
    });
    menu.addEventListener("pointerdown", (event) => event.preventDefault());
    get("post-body").addEventListener("keydown", (event) => {
      if (menu.hidden || event.isComposing) return;
      if (event.key === "Tab") { closeCommands(); return; }
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeCommands(); return; }
      if (!items.length) return;
      if (["ArrowDown", "ArrowUp", "Home", "End", "Enter"].includes(event.key)) {
        event.preventDefault(); event.stopPropagation();
        if (event.key === "Enter") choose(active);
        else {
          active = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
            : (active + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
          highlight(); menu.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
        }
      }
    }, true);
    window.addEventListener("resize", position);
    destroyCommands = () => { unsubscribe(); window.removeEventListener("resize", position); suggestions.removeSuggestionMenu("/"); };
  }
  async function load() {
    get("post-retry").hidden = true;
    showStatus("Loading draft…");
    try {
      const [postResult, categoryResult] = await Promise.all([
        requestPublishing<WorkPost>(path), requestPublishing<{ categories: WorkCategory[] }>("/categories"),
      ]);
      post = postResult; categories = categoryResult.categories;
      title.value = post.title; category.replaceChildren(new Option("Choose a category", ""));
      categories.forEach((item) => category.append(new Option(item.name, item.id)));
      category.value = post.categoryId || "";
      editor = BlockNoteEditor.create({
        schema,
        initialContent: (post.blocks.length ? toBodyBlocks(post.blocks) : [{ type: "paragraph", content: [] }]) as PartialBodyBlock[],
        domAttributes: { editor: { role: "textbox", "aria-label": "Post body", "aria-describedby": "body-help", "aria-multiline": "true", spellcheck: "true" } },
        linkOptions: { isValidLink: (href: string) => Boolean(safeLink(href)) },
        pasteHandler: ({ event, defaultPasteHandler }) => {
          if (event.clipboardData?.files.length) { showStatus("Use Add image or Add video to upload a file."); return true; }
          return defaultPasteHandler({ prioritizeMarkdownOverHTML: false, plainTextAsMarkdown: false });
        },
      });
      editor.mount(get("post-body"));
      ["body-toolbar", "block-controls", "media-details", "post-link-form", "media-upload-panel", "block-command-menu"].forEach((name) => editor.registerPortalElement(get(name)));
      ready = true; saved = JSON.stringify(payload());
      installCommands();
      editor.onChange(() => refresh()); editor.onSelectionChange(() => updateSelection());
      for (const block of post.blocks) if (block.type === "video") videos.track(block.videoId);
      for (const job of videos.recovered) {
        if (!editor.document.some((block) => block.type === "video" && block.props.videoId === job.id)) {
          insert({ type: "video", props: { videoId: job.id } });
        }
      }
      lastMessage = videos.recovered.length ? "Recovered video upload. Save draft to keep it." : "";
      get("post-writing").hidden = false; refresh();
      void videos.refresh();
    } catch (error) { showStatus(message(error)); get("post-retry").hidden = false; }
  }
  async function saveDraft(): Promise<boolean> {
    if (!dirty()) return true;
    const value = payload();
    if (!value.title) { showStatus("Add a title before saving."); title.focus(); return false; }
    if (!value.categoryId) { showStatus("Choose a category before saving your draft."); category.focus(); return false; }
    if (value.blocks.some((block) => block.type === "image" && !block.alt.trim())) {
      showStatus("Add an image description to every image before saving."); return false;
    }
    busy = true; refresh();
    try {
      const result = await requestPublishing<{ revision: number }>(path, "PUT", { ...value, revision: post.revision });
      post.revision = result.revision; post.title = value.title; post.categoryId = value.categoryId; post.blocks = value.blocks;
      saved = JSON.stringify(value);
      videos.draftSaved();
      lastMessage = post.status === "published" ? "Draft saved. Published version unchanged." : "Draft saved. Not published.";
      successMessage = true;
      busy = false; refresh(); return true;
    } catch (error) { busy = false; showStatus(message(error)); refresh(); return false; }
  }
  saveButton.addEventListener("click", () => { if (!busy && !imageUploading) void saveDraft(); });
  publishButton.addEventListener("click", async () => {
    if (busy || !canPublish()) return;
    const missingAlt = payload().blocks.some((block) => block.type === "image" && !block.alt.trim());
    if (missingAlt) { showStatus("Add an image description to every image before publishing."); return; }
    if (!(await saveDraft())) return;
    busy = true; closeCommands(); refresh(); showStatus("Publishing…");
    try {
      const result = await requestPublishing<{ revision: number }>(`${path}/publish`, "POST", { revision: post.revision });
      post.revision = result.revision; post.status = "published";
      lastMessage = "Published.";
      successMessage = true;
      busy = false; refresh();
    } catch (error) { busy = false; showStatus(message(error)); refresh(); }
  });
  unpublishButton.addEventListener("click", async () => {
    if (busy || !window.confirm("Unpublish this post? It will disappear from the public site, but your draft and media will be kept.")) return;
    busy = true; closeCommands(); refresh(); showStatus("Unpublishing…");
    try {
      const result = await requestPublishing<{ revision: number }>(`${path}/unpublish`, "POST", { revision: post.revision });
      post.revision = result.revision; post.status = "draft";
      lastMessage = "Unpublished. Draft kept.";
      successMessage = true;
      busy = false; refresh();
    } catch (error) { busy = false; showStatus(message(error)); refresh(); }
  });
  title.addEventListener("input", refresh); category.addEventListener("change", refresh);
  get("post-retry").addEventListener("click", () => void load());
  get("block-paragraph").addEventListener("click", () => insert({ type: "paragraph" }));
  get("block-heading").addEventListener("click", () => insert({ type: "heading", props: { level: 2 } }));
  get("block-undo").addEventListener("click", () => { editor.undo(); editor.focus(); });
  get("block-redo").addEventListener("click", () => { editor.redo(); editor.focus(); });
  get("block-up").addEventListener("click", () => { if (selectedBlockId) { editor.moveBlocksUp(selectedBlockId); editor.focus(); } });
  get("block-down").addEventListener("click", () => { if (selectedBlockId) { editor.moveBlocksDown(selectedBlockId); editor.focus(); } });
  get("block-remove").addEventListener("click", () => {
    if (!selectedBlockId || busy) return;
    const current = editor.getBlock(selectedBlockId);
    const hasContent = current?.type === "image" || current?.type === "video" || (current?.content && JSON.stringify(current.content) !== "[]");
    if (hasContent && !window.confirm("Remove this block? You can use Undo to restore it.")) return;
    if (current?.type === "video") videos.detach(current.props.videoId);
    editor.removeBlocks([selectedBlockId]); editor.focus(); refresh();
  });
  get("media-alt").addEventListener("input", () => {
    if (mediaBlockId && editor.getBlock(mediaBlockId)?.type === "image") {
      editor.updateBlock(mediaBlockId, { type: "image", props: { alt: get<HTMLInputElement>("media-alt").value } });
    }
  });
  get("media-caption").addEventListener("input", () => {
    if (!mediaBlockId) return;
    const block = editor.getBlock(mediaBlockId);
    if (block?.type === "image" || block?.type === "video") editor.updateBlock(mediaBlockId, { type: block.type, props: { caption: get<HTMLTextAreaElement>("media-caption").value } });
  });
  get("post-body").addEventListener("drop", (event) => {
    if (event.dataTransfer?.files.length) { event.preventDefault(); event.stopPropagation(); showStatus("Use Add image or Add video to upload a file."); }
  }, true);
  // Tab moves to the next actual control instead of silently indenting an ordered body.
  get("post-body").addEventListener("keydown", (event) => { if (event.key === "Tab") event.stopPropagation(); }, true);
  get("block-link").addEventListener("click", () => {
    const selection = editor.prosemirrorState.selection;
    const existing = editor.getSelectedLinkUrl();
    if (selection.empty && !existing) { showStatus("Select the words to link first."); editor.focus(); return; }
    linkSelection = selection.getBookmark(); linkDocument = editor.prosemirrorState.doc;
    get<HTMLInputElement>("post-link-url").value = existing || "";
    get("post-link-form").hidden = false; get<HTMLInputElement>("post-link-url").focus();
  });
  function restoreLinkSelection() {
    if (!linkSelection || !linkDocument?.eq(editor.prosemirrorState.doc)) {
      showStatus("The text changed. Select the words and try again."); return false;
    }
    editor.prosemirrorView.dispatch(editor.prosemirrorState.tr.setSelection(linkSelection.resolve(editor.prosemirrorState.doc)));
    return true;
  }
  get<HTMLFormElement>("post-link-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const value = get<HTMLInputElement>("post-link-url").value.trim();
    if (!safeLink(value)) { showStatus("Use a full https:// or http:// link without credentials."); return; }
    if (!restoreLinkSelection()) return;
    if (editor.prosemirrorState.selection.empty) {
      const mark = editor.getLinkMarkAtPos(editor.prosemirrorState.selection.anchor);
      if (mark) editor.editLink(value, mark.text);
    } else editor.createLink(value);
    get("post-link-form").hidden = true; editor.focus();
  });
  get("post-link-remove").addEventListener("click", () => {
    if (!restoreLinkSelection()) return;
    const { from, to, empty } = editor.prosemirrorState.selection;
    if (empty) editor.deleteLink();
    else editor.prosemirrorView.dispatch(editor.prosemirrorState.tr.removeMark(from, to, editor.prosemirrorState.schema.marks.link));
    get("post-link-form").hidden = true; editor.focus();
  });
  get("post-link-cancel").addEventListener("click", () => { get("post-link-form").hidden = true; editor.focus(); });

  async function openMedia(kind: "image" | "video", resumeId?: string, point = insertionPoint(true)) {
    const request = ++mediaPanelRequest;
    closeCommands();
    mediaKind = kind; resumeVideoId = resumeId; mediaInsertion = point;
    get("media-upload-panel").hidden = false;
    get("media-upload-heading").textContent = resumeId ? "Resume video" : kind === "image" ? "Add image" : "Add video";
    const help = get("media-upload-help");
    help.textContent = kind === "image" ? "JPEG, PNG or WebP · up to 4 MiB"
      : resumeId ? "Choose the same original file to resume." : "";
    help.hidden = !help.textContent;
    const input = get<HTMLInputElement>("post-media-file");
    input.accept = kind === "image" ? "image/jpeg,image/png,image/webp" : "video/*,.mov,.mp4,.m4v,.mkv,.webm";
    input.value = ""; mediaStatus("");
    const start = get<HTMLButtonElement>("media-upload-start");
    start.disabled = kind === "video"; input.disabled = kind === "video"; videoPolicy = undefined;
    if (kind === "video") {
      mediaStatus("Checking upload limits…");
      try {
        const policy = await requestPublishing<VideoPolicy>("/video-policy");
        if (request !== mediaPanelRequest) return;
        if (!Number.isSafeInteger(policy.maxBytes) || policy.maxBytes <= 0 || !Array.isArray(policy.contentTypes) || !policy.contentTypes.length) {
          throw new Error("Video upload limits are unavailable. Ask the site owner to check the video service configuration.");
        }
        videoPolicy = policy;
        // Include extensions because some browsers report empty or generic MIME types for originals.
        const extensions = [".mp4", ".m4v", ".mov", ".mkv", ".webm"].filter((extension) =>
          videoContentType({ name: `original${extension}`, type: "" }, policy.contentTypes));
        input.accept = [...policy.contentTypes, ...extensions].join(",");
        const unit = policy.maxBytes >= 1024 ** 3 ? "GiB" : policy.maxBytes >= 1024 ** 2 ? "MiB" : "bytes";
        const size = new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(policy.maxBytes / (unit === "GiB" ? 1024 ** 3 : unit === "MiB" ? 1024 ** 2 : 1));
        const names: Record<string, string> = { "video/mp4": "MP4", "video/quicktime": "MOV", "video/x-matroska": "MKV", "video/webm": "WebM" };
        const formats = policy.contentTypes.map((type) => names[type] || type).join(", ");
        const duration = policy.maxDurationSeconds;
        const durationLimit = duration && Number.isFinite(duration) && duration > 0
          ? ` · ${new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(duration >= 60 ? duration / 60 : duration)} ${duration >= 60 ? "min" : "sec"} max` : "";
        help.textContent = `${resumeId ? "Choose the same original file. " : ""}${formats} · ${size} ${unit}${durationLimit}`;
        help.hidden = false; mediaStatus("");
        start.disabled = false; input.disabled = false; input.focus();
      } catch (error) { if (request === mediaPanelRequest) mediaStatus(message(error)); }
    } else input.focus();
  }
  get("block-image").addEventListener("click", () => openMedia("image"));
  get("block-video").addEventListener("click", () => openMedia("video"));
  get("media-upload-cancel").addEventListener("click", () => { mediaPanelRequest++; get("media-upload-panel").hidden = true; editor.focus(); });
  get("media-upload-start").addEventListener("click", async () => {
    const file = get<HTMLInputElement>("post-media-file").files?.[0];
    if (!file || imageUploading) { mediaStatus("Choose a file first."); return; }
    const point = mediaInsertion!;
    const request = mediaPanelRequest;
    const resumeId = resumeVideoId;
    const start = get<HTMLButtonElement>("media-upload-start");
    start.disabled = true;
    if (mediaKind === "image") {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || !file.size || file.size > 4 * 1024 * 1024) {
        mediaStatus("Choose a JPEG, PNG, or WebP image no larger than 4 MiB."); start.disabled = false; return;
      }
      imageUploading = true; refresh(); mediaStatus("Uploading image…");
      try {
        const body = new FormData(); body.set("file", file);
        const result = await requestPublishing<{ id: string; url: string }>("/images", "POST", body);
        const inserted = insertMedia({ type: "image", props: { assetId: result.id, url: result.url } }, point);
        if (request === mediaPanelRequest) {
          get("media-upload-panel").hidden = true;
          editor.setTextCursorPosition(inserted.id); updateSelection(); get<HTMLInputElement>("media-alt").focus();
        }
        showStatus("Add an image description before saving.");
      } catch (error) { if (request === mediaPanelRequest) mediaStatus(message(error)); else showStatus(message(error)); }
      finally { imageUploading = false; if (request === mediaPanelRequest) start.disabled = false; refresh(); }
    } else {
      const contentType = videoPolicy && videoContentType(file, videoPolicy.contentTypes);
      if (!videoPolicy || !file.size || file.size > videoPolicy.maxBytes || !contentType) {
        mediaStatus("Choose a video within the configured size limit and accepted formats shown above.");
        start.disabled = false; return;
      }
      mediaStatus("");
      try {
        // The manager attaches a durable video block before transferring the original bytes.
        await videos.upload(file, resumeId, {
          contentType, onAttach: (videoId) => insertMedia({ type: "video", props: { videoId } }, point),
        });
        if (request === mediaPanelRequest) { get("media-upload-panel").hidden = true; resumeVideoId = undefined; }
      } catch (error) { if (request === mediaPanelRequest) mediaStatus(message(error)); else showStatus(message(error)); }
      finally { if (request === mediaPanelRequest) start.disabled = false; refresh(); }
    }
  });
  function clearPreview() { previewCleanups.forEach((cleanup) => cleanup()); previewCleanups = []; previewVideoUpdates.clear(); }
  function videoPreview(block: Extract<WorkBlock, { type: "video" }>, figure: HTMLElement) {
    const video = document.createElement("video"); video.controls = true; video.playsInline = true; video.preload = "metadata";
    video.setAttribute("aria-label", block.caption || "Post video");
    const note = document.createElement("p"); note.className = "mt-3 text-sm leading-relaxed"; note.setAttribute("role", "status");
    const renew = document.createElement("button"); renew.type = "button"; renew.className = "publishing-button mt-3";
    renew.textContent = "Refresh private playback"; renew.setAttribute("aria-label", `Refresh private playback${block.caption ? `: ${block.caption}` : ""}`);
    let cleanup: (() => void) | undefined;
    let restore: (() => void) | undefined;
    let hasSource = false;
    function setSource(playbackUrl: string, posterUrl?: string, preserve = false) {
      const time = preserve ? video.currentTime : 0;
      const resume = preserve && !video.paused;
      if (restore) video.removeEventListener("loadedmetadata", restore);
      cleanup?.();
      if (posterUrl) video.poster = posterUrl;
      video.hidden = false; hasSource = true;
      restore = () => {
        if (time > 0) video.currentTime = Number.isFinite(video.duration) ? Math.min(time, Math.max(0, video.duration - .05)) : time;
        if (resume) void video.play().catch(() => { note.textContent = "Private playback refreshed. Press Play to continue."; });
      };
      video.addEventListener("loadedmetadata", restore, { once: true });
      cleanup = attachVideoPlayback(video, playbackUrl);
      if (resume) void video.play().catch(() => { /* The metadata callback resumes once the new stream is attached. */ });
      note.textContent = preserve ? "Private playback refreshed. Your draft and playback position are kept." : "";
    }
    video.addEventListener("playback-unavailable", () => {
      note.textContent = "Private playback may have expired. Choose Refresh private playback to continue without reloading or losing your draft.";
    });
    renew.addEventListener("click", async () => {
      renew.disabled = true; note.textContent = "Refreshing private playback…";
      try {
        const fresh = await requestPublishing<{ playbackUrl: string; posterUrl?: string }>(`/videos/${encodeURIComponent(block.videoId)}/preview`);
        const current = editor.document.find((item) => item.type === "video" && item.props.videoId === block.videoId);
        if (current) editor.updateBlock(current.id, { type: "video", props: { playbackUrl: fresh.playbackUrl, posterUrl: fresh.posterUrl || "" } });
        setSource(fresh.playbackUrl, fresh.posterUrl, true);
      } catch (error) { note.textContent = `${message(error)} Check the processing status below, then try Refresh private playback again.`; }
      finally { renew.disabled = false; }
    });
    if (block.playbackUrl) setSource(block.playbackUrl, block.posterUrl);
    else { video.hidden = true; note.textContent = "Video is uploading or processing. When it is ready, choose Refresh private playback."; }
    previewVideoUpdates.set(block.videoId, (state) => {
      // Background processing checks never rebuild or reset an already playing preview.
      if (!hasSource && state.playbackUrl) setSource(state.playbackUrl, state.posterUrl);
    });
    figure.append(video, note, renew);
    previewCleanups.push(() => { if (restore) video.removeEventListener("loadedmetadata", restore); cleanup?.(); });
  }
  function renderPreview() {
    clearPreview();
    get("post-preview-title").textContent = title.value || "Untitled post";
    get("post-preview-category").textContent = categories.find((item) => item.id === category.value)?.name || "";
    const body = get("post-preview-body"); body.replaceChildren();
    for (const block of bodyBlocks()) {
      if (block.type === "paragraph" || block.type === "heading") {
        const element = document.createElement(block.type === "heading" ? "h2" : "p");
        for (const inline of textToInline(block.text, block.links)) {
          if (inline.type === "text") element.append(document.createTextNode(inline.text));
          else {
            const link = document.createElement("a"); link.href = inline.href; link.textContent = inline.content.map((part) => part.text).join("");
            link.target = "_blank"; link.rel = "noopener"; element.append(link);
          }
        }
        body.append(element);
      } else {
        const figure = document.createElement("figure");
        if (block.type === "image") {
          if (block.url) { const image = document.createElement("img"); image.src = block.url; image.alt = block.alt; figure.append(image); }
          else { const note = document.createElement("p"); note.textContent = "Image attached. Preview is temporarily unavailable."; figure.append(note); }
        } else videoPreview(block, figure);
        if (block.caption) { const caption = document.createElement("figcaption"); caption.textContent = block.caption; figure.append(caption); }
        body.append(figure);
      }
    }
  }
  previewButton.addEventListener("click", () => {
    closeCommands();
    preview = !preview; previewButton.setAttribute("aria-pressed", String(preview));
    previewButton.textContent = preview ? "Back to writing" : "Preview";
    get("post-writing").hidden = preview; get("post-preview").hidden = !preview;
    get("media-upload-panel").hidden = true;
    if (preview) renderPreview(); else { clearPreview(); editor.focus(); }
  });
  window.addEventListener("beforeunload", (event) => { if (dirty() || busy || imageUploading || videos.uploading) event.preventDefault(); });
  window.addEventListener("pagehide", () => { clearPreview(); destroyCommands(); videos.destroy(); editor?.unmount(); });
  void load();
}
