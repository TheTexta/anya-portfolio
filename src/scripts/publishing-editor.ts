import {
  BlockNoteEditor, BlockNoteSchema, createBlockSpec, createHeadingBlockSpec, createParagraphBlockSpec, filterSuggestionItems,
} from "@blocknote/core";
import { SuggestionMenu } from "@blocknote/core/extensions";
import "@blocknote/core/style.css";
import { createFilmPlayer } from "../lib/video-playback";
import { message, PublishingError, requestPublishing, safeLink, uploadPublishingImage, type WorkBlock, type WorkCategory, type WorkPost } from "./publishing-api";
import { progressValue, stages } from "../lib/shared-cms/core";
import { installHistory } from "./publishing-history";
import { openLibrary } from "./publishing-library";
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
    const poster = document.createElement("img");
    poster.dataset.filmPoster = block.props.videoId; poster.alt = ""; poster.hidden = true; figure.append(poster);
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
type InsertionPoint = { id: string; replaceEmpty: boolean; replaceAsset?: string };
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
  const deleteButton = get<HTMLButtonElement>("post-delete");
  const deleteReview = get<HTMLDialogElement>("post-delete-review");
  const deleteCancel = get<HTMLButtonElement>("post-delete-cancel");
  const deleteConfirm = get<HTMLButtonElement>("post-delete-confirm");
  let deletionNeedsRefresh = false;
  let deleted = false;
  let deletionTarget: Pick<WorkPost, "id" | "title" | "slug" | "revision"> | undefined;
  const previewButton = get<HTMLButtonElement>("post-preview-toggle");
  const review = get<HTMLDialogElement>("post-publish-review");
  const reviewConfirm = get<HTMLButtonElement>("post-publish-confirm");
  let reviewedValue = "";
  let post: WorkPost;
  let categories: WorkCategory[] = [];
  let editor: BodyEditor;
  let saved = "";
  let autoSaving = false;
  let saveIssue: "Save conflict" | "Save unconfirmed" | undefined;
  let pendingSave: ReturnType<typeof setTimeout> | undefined;
  let scheduledValue = "";
  let busy = false;
  let ready = false;
  let preview = false;
  let imageUploading = false;
  let mediaKind: "image" | "video" = "image";
  let resumeVideoId: string | undefined;
  let selectedBlockId: string | undefined;
  let mediaBlockId: string | undefined;
  let previewCleanups: (() => void)[] = [];
  type VideoUpdate = Pick<VideoState, "id" | "status" | "previewReady" | "playbackUrl" | "posterUrl">;
  const previewVideoUpdates = new Set<(state: VideoUpdate) => void>();
  const playback = new Map<string, { playbackUrl: string; posterUrl?: string }>();
  let videoPolicy: VideoPolicy | undefined;
  let mediaPanelRequest = 0;
  let mediaInsertion: InsertionPoint | undefined;
  let closeLibrary: (() => void) | undefined;
  let lastMessage = "";
  let successMessage = false;
  let closeCommands = () => {};
  let destroyCommands = () => {};
  let linkSelection: ReturnType<BodyEditor["prosemirrorState"]["selection"]["getBookmark"]> | undefined;
  let linkDocument: BodyEditor["prosemirrorState"]["doc"] | undefined;
  let attachedVideoIds = new Set<string>();
  let loadingDraft = true;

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
  function payload(source?: WorkPost) {
    const blocks: WorkBlock[] = (source ? source.blocks : bodyBlocks()).map((block) => {
      if (block.type === "image") {
        const { url: _url, ...stored } = block; return stored;
      }
      if (block.type === "video") {
        const { playbackUrl: _playback, posterUrl: _poster, ...stored } = block; return stored;
      }
      return block;
    });
    return { title: source ? source.title : title.value.trim(), categoryId: source ? source.categoryId : category.value || null, blocks };
  }
  function dirty() { return ready && (!!saveIssue || JSON.stringify(payload()) !== saved); }
  function editingLocked() { return busy || deletionNeedsRefresh || deleted; }
  function deletionBlockReason() {
    if (!ready || deleted) return "Wait for the saved post to load.";
    if (deletionNeedsRefresh) return "Return to Blog posts to check whether this post was deleted or changed before trying again.";
    if (post.status !== "draft") return "Unpublish this post before deleting it. Uploaded files will be kept.";
    if (busy || autoSaving) return "Wait for the current save or publication change to finish before deleting.";
    if (dirty()) return "Save your changes and resolve any save errors before deleting this post.";
    if (imageUploading || videos.uploading || payload().blocks.some(block =>
      block.type === "video" && !["ready", "published", "failed"].includes(videos.state(block.videoId) || ""))) {
      return "Finish uploads and film processing before deleting this post.";
    }
    if (!Number.isSafeInteger(post.revision) || post.revision < 0) return "Reload the saved post before deleting.";
    return "";
  }
  function canPublish() {
    if (!ready || editingLocked() || !title.value.trim() || !category.value || imageUploading) return false;
    return payload().blocks.every((block) => block.type !== "video" || ["ready", "published"].includes(videos.state(block.videoId) || ""));
  }
  function refresh() {
    if (!ready) return;
    const value = payload();
    const currentVideoIds = new Set(value.blocks.flatMap((block) => block.type === "video" ? [block.videoId] : []));
    for (const videoId of attachedVideoIds) if (!currentVideoIds.has(videoId)) {
      videos.detach(videoId); playback.delete(videoId);
    }
    for (const videoId of currentVideoIds) if (!attachedVideoIds.has(videoId)) {
      videos.track(videoId);
      if (!loadingDraft) void videos.refresh(videoId);
    }
    attachedVideoIds = currentVideoIds;
    get("post-body").querySelectorAll<HTMLImageElement>("img[data-film-poster]").forEach(image => {
      const poster = playback.get(image.dataset.filmPoster!)?.posterUrl;
      if (poster && image.getAttribute("src") !== poster) image.src = poster;
      if (!poster) image.removeAttribute("src");
      image.hidden = !poster;
    });
    const serialized = JSON.stringify(value);
    const changed = !!saveIssue || serialized !== saved;
    const locked = editingLocked();
    const blocked = locked || imageUploading || autoSaving || !!saveIssue || review.open || deleteReview.open;
    const autosave = changed && !blocked && value.title && value.categoryId &&
      !value.blocks.some(block => block.type === "image" && !block.alt.trim()) ? serialized : "";
    // Progress polls, selection and signed URL renewals must not postpone saves.
    if (scheduledValue !== autosave) {
      clearTimeout(pendingSave); scheduledValue = autosave;
      if (autosave) pendingSave = setTimeout(() => void saveDraft(true), 2500);
    }
    get<HTMLButtonElement>("post-history-open").disabled = locked;
    get("media-upload-panel").inert = locked;
    get("video-jobs").inert = locked;
    get("post-link-form").inert = locked;
    get<HTMLButtonElement>("media-replace").disabled = locked || imageUploading;
    saveButton.disabled = locked || imageUploading || autoSaving || deleteReview.open || !changed || !title.value.trim() || !category.value;
    publishButton.disabled = blocked || !canPublish();
    unpublishButton.disabled = blocked;
    unpublishButton.hidden = post.status !== "published";
    const deleteReason = deletionBlockReason();
    deleteButton.hidden = post.status !== "draft";
    deleteButton.disabled = !!deleteReason || review.open || deleteReview.open;
    deleteConfirm.disabled = !!deleteReason;
    get("post-delete-help").hidden = false;
    get("post-delete-help").textContent = deleteReason || "Delete post permanently removes this saved draft and its revisions, not uploaded files.";
    get("post-delete-recovery").hidden = !deletionNeedsRefresh;
    get("post-publish-label").textContent = post.status === "published" ? "Update published post" : "Publish";
    get("post-publish-label").setAttribute("aria-hidden", String(busy));
    get("post-publish-pending").setAttribute("aria-hidden", String(!busy));
    publishButton.setAttribute("aria-busy", String(busy));
    previewButton.disabled = locked;
    title.disabled = locked; category.disabled = locked;
    editor.isEditable = !locked;
    get("post-state").textContent = `${post.status === "published" ? "Published" : "Draft"} · ${autoSaving ? "Saving draft…" : saveIssue || (changed ? "Unsaved changes" : "Saved")}`;
    const feedback = busy ? "Saving…" : (changed && successMessage ? "" : lastMessage) ||
      (!category.value ? "Choose a category to save or publish." : changed && !value.title ? "Add a title to save this draft." :
        changed && value.blocks.some(block => block.type === "image" && !block.alt.trim()) ? "Add an image description to every image before saving." : "");
    status.textContent = feedback; status.hidden = !feedback;
    get("post-recovery").hidden = !saveIssue;
    get("body-toolbar").querySelectorAll<HTMLButtonElement>("button").forEach((button) => {
      button.disabled = locked || (imageUploading && (button.id === "block-image" || button.id === "block-video"));
    });
    updateSelection();
  }
  function updateSelection() {
    if (!editor || !ready) return;
    const locked = editingLocked();
    const current = editor.getTextCursorPosition().block;
    selectedBlockId = current.id;
    const index = editor.document.findIndex((block) => block.id === current.id);
    get("block-current").textContent = `Block ${index >= 0 ? index + 1 : ""}: ${current.type}`;
    get<HTMLButtonElement>("block-up").disabled = locked || index <= 0;
    get<HTMLButtonElement>("block-down").disabled = locked || index < 0 || index === editor.document.length - 1;
    get<HTMLButtonElement>("block-remove").disabled = locked;
    const jump = get<HTMLSelectElement>("block-jump");
    if (document.activeElement !== jump) {
      const options = editor.document.map((block, position) => {
        const text = block.type === "paragraph" || block.type === "heading"
          ? inlineLabel(block.content) : block.props.caption || (block.type === "image" ? block.props.alt : "Film");
        return new Option(`${position + 1}. ${block.type} — ${text.slice(0, 70) || "Empty"}`, block.id);
      });
      jump.replaceChildren(...options); jump.value = current.id;
    }
    jump.disabled = locked;
    const media = current.type === "image" || current.type === "video";
    get("media-details").hidden = !media;
    if (media) {
      const alt = get<HTMLInputElement>("media-alt");
      const caption = get<HTMLTextAreaElement>("media-caption");
      if (mediaBlockId !== current.id || document.activeElement !== caption) caption.value = current.props.caption;
      if (current.type === "image" && (mediaBlockId !== current.id || document.activeElement !== alt)) alt.value = current.props.alt;
      get("media-alt-row").hidden = current.type !== "image";
      alt.disabled = locked; caption.disabled = locked; mediaBlockId = current.id;
    } else mediaBlockId = undefined;
  }
  function updateVideo(state: VideoUpdate) {
    if (!ready || !attachedVideoIds.has(state.id)) return;
    // Signed playback and background processing must not generate undo steps.
    if (state.playbackUrl) playback.set(state.id, { playbackUrl: state.playbackUrl, posterUrl: state.posterUrl });
    if (state.status === "failed" || (state.status === "processing" && !state.previewReady)) playback.delete(state.id);
    for (const update of previewVideoUpdates) update(state);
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
    if (point.replaceAsset) {
      const previousId = anchor.type === "image" ? anchor.props.assetId : anchor.type === "video" ? anchor.props.videoId : undefined;
      if (anchor.type !== block.type || previousId !== point.replaceAsset) {
        throw new Error("This block changed. Select it again before replacing the media.");
      }
      if (anchor.type === "image" || anchor.type === "video") {
        block = { ...block, props: { ...block.props, caption: anchor.props.caption } } as PartialBodyBlock;
      }
    }
    // A slash-only paragraph becomes the media block; never leave its empty query block behind.
    const replace = point.replaceEmpty && (anchor.type === "paragraph" || anchor.type === "heading")
      && !anchor.content.length && !anchor.children.length;
    const inserted = replace || point.replaceAsset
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
      videos.draftSaved(new Set(post.blocks.flatMap(block => block.type === "video" ? [block.videoId] : [])));
      for (const job of videos.recovered) {
        if (!editor.document.some((block) => block.type === "video" && block.props.videoId === job.id)) {
          insert({ type: "video", props: { videoId: job.id } });
        }
      }
      lastMessage = videos.recovered.length ? "Recovered video upload. Save draft to keep it." : "";
      get("post-writing").hidden = false; refresh(); loadingDraft = false;
      void videos.refresh();
    } catch (error) { showStatus(message(error)); get("post-retry").hidden = false; }
  }
  async function saveDraft(automatic = false): Promise<boolean> {
    if (editingLocked() || deleteReview.open || autoSaving || (automatic && saveIssue) || imageUploading || !ready) return false;
    if (!dirty()) return true;
    const value = payload();
    if (!value.title) { showStatus("Add a title before saving."); title.focus(); return false; }
    if (!value.categoryId) { showStatus("Choose a category before saving your draft."); category.focus(); return false; }
    if (value.blocks.some((block) => block.type === "image" && !block.alt.trim())) {
      showStatus("Add an image description to every image before saving."); return false;
    }
    autoSaving = automatic; busy = !automatic; refresh();
    try {
      const revision = post.revision;
      try {
        const result = await requestPublishing<{ revision: number }>(path, "PUT", { ...value, revision });
        if (result.revision !== revision + 1) throw new Error("Unexpected revision.");
      } catch (error) {
        if (error instanceof PublishingError && error.status < 500) throw error;
        // A lost response can hide a committed write, even if the author undid
        // the edit in the meantime. Only adopt the exact submitted revision.
        saveIssue = "Save unconfirmed";
        const latest = await requestPublishing<WorkPost>(path).catch(() => null);
        if (latest?.id !== post.id || latest.revision !== revision + 1 || latest.status !== post.status ||
            !Array.isArray(latest.blocks) || JSON.stringify(payload(latest)) !== JSON.stringify(value)) {
          throw new Error("Save not confirmed. Keep this tab open and check the latest draft before retrying.");
        }
      }
      saveIssue = undefined;
      post.revision = revision + 1; post.title = value.title; post.categoryId = value.categoryId; post.blocks = value.blocks;
      saved = JSON.stringify(value);
      videos.draftSaved(new Set(value.blocks.flatMap(block => block.type === "video" ? [block.videoId] : [])));
      lastMessage = post.status === "published" ? "Draft saved. Published version unchanged." : "Draft saved. Not published.";
      successMessage = true;
      return !dirty();
    } catch (error) {
      if (error instanceof PublishingError && error.status === 409) saveIssue = "Save conflict";
      // Suppress a retry loop for an unchanged snapshot after network/validation errors.
      scheduledValue = JSON.stringify(value);
      showStatus(message(error));
      return false;
    } finally { busy = false; autoSaving = false; refresh(); }
  }
  installHistory(path, () => post.revision, async sourceRevision => {
    if (editingLocked() || deleteReview.open || autoSaving || dirty() || imageUploading || videos.uploading) {
      throw new Error("Finish uploads and save your current edits before restoring an earlier draft.");
    }
    busy = true; closeMedia(); refresh();
    try {
      const draft = await requestPublishing<WorkPost>(`${path}/restore`, "POST", { revision: post.revision, sourceRevision });
      if (draft.id !== post.id || draft.revision !== post.revision + 1) throw new Error("Restore not confirmed. Reload to check the latest version.");
      // A fresh editor session resets the undo stack and requests new private URLs.
      busy = false; location.reload();
    } catch (error) { busy = false; refresh(); throw error; }
  }, () => payload(), categoryId => categories.find(item => item.id === categoryId)?.name || categoryId || "No category");
  saveButton.addEventListener("click", () => { if (!busy && !imageUploading) void saveDraft(); });
  async function changePublication(action: "publish" | "unpublish") {
    if (editingLocked() || deleteReview.open) return;
    const publishing = action === "publish";
    const expectedStatus = publishing ? "published" : "draft";
    busy = true; closeCommands(); refresh(); showStatus(publishing ? "Publishing…" : "Unpublishing…");
    try {
      const result = await requestPublishing<WorkPost & { mediaCleanupPending?: boolean }>(`${path}/${action}`, "POST", { revision: post.revision });
      if (result.id !== post.id || result.revision !== post.revision + 1 || result.status !== expectedStatus) {
        throw new Error("Publication change not confirmed. Check the latest post in another tab before retrying.");
      }
      post.revision = result.revision; post.status = result.status;
      lastMessage = publishing ? "Published." : "Unpublished. Draft kept.";
      if (result.mediaCleanupPending) lastMessage += " Older video links may still work while cleanup is pending. Check Blog posts again shortly.";
      successMessage = !result.mediaCleanupPending;
    } catch (error) { showStatus(message(error)); }
    finally { busy = false; refresh(); }
  }
  publishButton.addEventListener("click", () => {
    if (busy || autoSaving || saveIssue || !canPublish()) return;
    const missingAlt = payload().blocks.some((block) => block.type === "image" && !block.alt.trim());
    if (missingAlt) { showStatus("Add an image description to every image before publishing."); return; }
    const value = payload();
    reviewedValue = JSON.stringify(value);
    const count = (type: WorkBlock["type"]) => value.blocks.filter(block => block.type === type).length;
    get("publish-review-summary").textContent = `“${value.title}” · ${categories.find(item => item.id === value.categoryId)?.name || ""}\n${value.blocks.length} blocks in reading order · ${count("image")} images · ${count("video")} films · All image descriptions present; attached films ready.${value.blocks.length ? "" : " This post has no body content."}${post.status === "published" ? " This replaces the version currently live." : ""}`;
    reviewConfirm.textContent = post.status === "published" ? "Update now" : "Publish now";
    get("publish-review-status").textContent = "";
    reviewConfirm.disabled = false;
    review.showModal(); refresh();
  });
  review.addEventListener("close", refresh);
  reviewConfirm.addEventListener("click", async () => {
    if (busy || autoSaving || saveIssue || !canPublish()) return;
    if (JSON.stringify(payload()) !== reviewedValue) {
      get("publish-review-status").textContent = "The draft changed. Close this review and check it again before publishing.";
      reviewConfirm.disabled = true; return;
    }
    reviewConfirm.disabled = true;
    if (!(await saveDraft()) || dirty() || !canPublish()) { review.close(); return; }
    // Closing review during a slow save cancels publication, not the private save.
    if (!review.open) return;
    review.close();
    await changePublication("publish");
  });
  unpublishButton.addEventListener("click", async () => {
    if (editingLocked() || autoSaving || deleteReview.open || !window.confirm("Unpublish this post? It will disappear from the public site, but your draft and media will be kept.")) return;
    await changePublication("unpublish");
  });
  deleteButton.addEventListener("click", () => {
    if (deletionBlockReason() || review.open || deleteReview.open) return;
    deletionTarget = { id: post.id, title: post.title, slug: post.slug, revision: post.revision };
    get("post-delete-target").textContent = `“${post.title}” · /work/${post.slug} · Saved revision ${post.revision}`;
    get("post-delete-status").textContent = "";
    deleteCancel.textContent = "Cancel";
    closeCommands(); closeMedia();
    deleteReview.showModal(); refresh(); deleteCancel.focus();
  });
  deleteReview.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
  deleteReview.addEventListener("close", () => {
    deletionTarget = undefined; refresh();
    // The trigger was disabled while reviewing, so native dialog focus restoration
    // may run before refresh re-enables it.
    if (deletionNeedsRefresh) get("post-delete-recovery").querySelector<HTMLAnchorElement>("a")!.focus();
    else deleteButton.focus();
  });
  deleteCancel.addEventListener("click", () => { if (!busy) deleteReview.close(); });
  deleteConfirm.addEventListener("click", async () => {
    const target = deletionTarget;
    if (!target || !deleteReview.open || deleteConfirm.disabled || deletionBlockReason()) return;
    if (post.id !== target.id || post.title !== target.title || post.slug !== target.slug || post.revision !== target.revision) {
      get("post-delete-status").textContent = "The saved post changed. Close this review and check it again before deleting.";
      deleteConfirm.disabled = true; return;
    }
    busy = true; deleteCancel.disabled = true; refresh();
    get("post-delete-status").textContent = "Deleting post…";
    try {
      const result = await requestPublishing<{ deletedId: string }>(`${path}/delete`, "POST", {
        revision: target.revision, slug: target.slug, confirm: "delete-permanently",
      });
      if (result?.deletedId !== target.id) throw new Error();
      // Never leave a writable/autosaving editor or a Back entry for a deleted post.
      deleted = true; ready = false; busy = false;
      clearTimeout(pendingSave); videos.destroy();
      window.location.replace("/admin/posts");
    } catch (error) {
      deletionNeedsRefresh = true; busy = false;
      get("post-delete-status").textContent = error instanceof PublishingError && error.status < 500
        ? `${error.message} Return to Blog posts to check the latest saved state.`
        : "Deletion not confirmed. Return to Blog posts to check whether the post is still there.";
      deleteCancel.disabled = false; deleteCancel.textContent = "Close";
      refresh(); deleteCancel.focus();
    }
  });
  title.addEventListener("input", refresh); category.addEventListener("change", refresh);
  get("post-retry").addEventListener("click", () => void load());
  get("block-paragraph").addEventListener("click", () => insert({ type: "paragraph" }));
  get("block-heading").addEventListener("click", () => insert({ type: "heading", props: { level: 2 } }));
  get("block-undo").addEventListener("click", () => { editor.undo(); editor.focus(); });
  get("block-redo").addEventListener("click", () => { editor.redo(); editor.focus(); });
  get<HTMLSelectElement>("block-jump").addEventListener("change", event => {
    if (busy) return;
    editor.setTextCursorPosition((event.target as HTMLSelectElement).value); editor.focus(); updateSelection();
    const selected = get("post-body").querySelector(`[data-id="${CSS.escape(selectedBlockId!)}"]`);
    selected?.scrollIntoView({ block: "center", behavior: "instant" });
  });
  get("block-up").addEventListener("click", () => { if (selectedBlockId) { editor.moveBlocksUp(selectedBlockId); editor.focus(); } });
  get("block-down").addEventListener("click", () => { if (selectedBlockId) { editor.moveBlocksDown(selectedBlockId); editor.focus(); } });
  get("block-remove").addEventListener("click", () => {
    if (!selectedBlockId || busy) return;
    const current = editor.getBlock(selectedBlockId);
    const hasContent = current?.type === "image" || current?.type === "video" || (current?.content && JSON.stringify(current.content) !== "[]");
    if (hasContent && !window.confirm("Remove this block? You can use Undo to restore it.")) return;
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

  const browse = get<HTMLButtonElement>("media-browse");
  const library = get("media-library");
  function hideLibrary() {
    closeLibrary?.(); closeLibrary = undefined; library.hidden = true; library.replaceChildren();
    browse.setAttribute("aria-expanded", "false");
  }
  function closeMedia() {
    mediaPanelRequest++; hideLibrary(); get("media-upload-panel").hidden = true;
  }
  browse.onclick = () => {
    if (closeLibrary) { hideLibrary(); return; }
    const request = mediaPanelRequest;
    const point = mediaInsertion!;
    library.hidden = false; browse.setAttribute("aria-expanded", "true");
    closeLibrary = openLibrary(library, mediaKind, item => {
      if (request !== mediaPanelRequest || !closeLibrary) return;
      if (busy || imageUploading) { mediaStatus("Wait for the current save or upload to finish."); return; }
      try {
        if (mediaKind === "video") {
          const inserted = insertMedia({ type: "video", props: { videoId: item.id } }, point);
          closeMedia();
          editor.setTextCursorPosition(inserted.id); editor.focus();
        } else {
          const inserted = insertMedia({ type: "image", props: { assetId: item.id, alt: item.alt || "",
            url: `/api/admin/publishing/images/${encodeURIComponent(item.id)}` } }, point);
          closeMedia(); editor.setTextCursorPosition(inserted.id); updateSelection(); get("media-alt").focus();
          if (!item.alt) showStatus("Add an image description before saving.");
        }
      } catch (error) { mediaStatus(message(error)); }
    });
  };
  get("media-replace").onclick = () => {
    const block = mediaBlockId && editor.getBlock(mediaBlockId);
    if (!block || (block.type !== "image" && block.type !== "video")) return;
    void openMedia(block.type, undefined, { id: block.id, replaceEmpty: false,
      replaceAsset: block.type === "image" ? block.props.assetId : block.props.videoId });
  };
  async function openMedia(kind: "image" | "video", resumeId?: string, point = insertionPoint(true)) {
    if (editingLocked() || deleteReview.open || !ready) return;
    const request = ++mediaPanelRequest;
    hideLibrary(); browse.hidden = Boolean(resumeId); browse.disabled = false;
    closeCommands();
    mediaKind = kind; resumeVideoId = resumeId; mediaInsertion = point;
    get("media-upload-panel").hidden = false;
    get("media-upload-heading").textContent = resumeId ? "Resume video" : `${point.replaceAsset ? "Replace" : "Add"} ${kind}`;
    const help = get("media-upload-help");
    help.textContent = kind === "image" ? "JPEG, PNG or WebP · up to 4 MiB"
      : resumeId ? "Choose the same original file to resume." : "";
    help.hidden = !help.textContent;
    const input = get<HTMLInputElement>("post-media-file");
    input.accept = kind === "image" ? "image/jpeg,image/png,image/webp" : "video/*,.mov,.mp4,.m4v,.mkv,.webm";
    input.value = ""; mediaStatus("");
    get("media-file-summary").textContent = "";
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
        start.disabled = false; input.disabled = false; if (library.hidden) input.focus();
      } catch (error) { if (request === mediaPanelRequest) mediaStatus(message(error)); }
    } else input.focus();
  }
  get("block-image").addEventListener("click", () => openMedia("image"));
  get("block-video").addEventListener("click", () => openMedia("video"));
  get("media-upload-cancel").addEventListener("click", () => { closeMedia(); editor.focus(); });
  get<HTMLInputElement>("post-media-file").addEventListener("change", event => {
    const file = (event.target as HTMLInputElement).files?.[0];
    get("media-file-summary").textContent = file ? `${file.name} · ${new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(file.size / 1024 ** 2)} MiB · ${resumeVideoId ? "Original will be verified before resuming." : "Not uploaded yet."}` : "";
  });
  get("media-upload-start").addEventListener("click", async () => {
    if (editingLocked() || deleteReview.open || !ready || get("media-upload-panel").hidden) return;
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
      hideLibrary(); imageUploading = true; refresh(); mediaStatus("Uploading image…");
      const progress = get<HTMLProgressElement>("media-upload-progress");
      progress.removeAttribute("value"); progress.hidden = false;
      try {
        const body = new FormData(); body.set("file", file);
        const result = await uploadPublishingImage<{ id: string; url: string }>(body, value => {
          if (request !== mediaPanelRequest) return;
          const percent = progressValue(value);
          if (percent === undefined) progress.removeAttribute("value"); else progress.value = percent;
          mediaStatus(percent === undefined ? `${stages.confirming}…` : `${stages.uploading} image · ${percent}% of bytes sent`);
        });
        const inserted = insertMedia({ type: "image", props: { assetId: result.id, url: result.url } }, point);
        if (request === mediaPanelRequest) {
          closeMedia();
          editor.setTextCursorPosition(inserted.id); updateSelection(); get<HTMLInputElement>("media-alt").focus();
        }
        showStatus("Add an image description before saving.");
      } catch (error) { if (request === mediaPanelRequest) mediaStatus(message(error)); else showStatus(message(error)); }
      finally { progress.hidden = true; imageUploading = false; if (request === mediaPanelRequest) start.disabled = false; refresh(); }
    } else {
      const contentType = videoPolicy && videoContentType(file, videoPolicy.contentTypes);
      if (!videoPolicy || !file.size || file.size > videoPolicy.maxBytes || !contentType) {
        mediaStatus("Choose a video within the configured size limit and accepted formats shown above.");
        start.disabled = false; return;
      }
      mediaStatus(""); hideLibrary(); browse.disabled = true;
      try {
        // The manager attaches a durable video block before transferring the original bytes.
        await videos.upload(file, resumeId, {
          contentType, onAttach: (videoId) => insertMedia({ type: "video", props: { videoId } }, point),
        });
        if (request === mediaPanelRequest) { closeMedia(); resumeVideoId = undefined; }
      } catch (error) { if (request === mediaPanelRequest) mediaStatus(message(error)); else showStatus(message(error)); }
      finally { if (request === mediaPanelRequest) { start.disabled = false; browse.disabled = false; } refresh(); }
    }
  });
  function clearPreview() { previewCleanups.forEach((cleanup) => cleanup()); previewCleanups = []; previewVideoUpdates.clear(); }
  function videoPreview(block: Extract<WorkBlock, { type: "video" }>, figure: HTMLElement) {
    const video = document.createElement("video"); video.controls = true; video.playsInline = true; video.preload = "metadata";
    video.setAttribute("aria-label", block.caption || "Post video");
    const note = document.createElement("p"); note.className = "mt-3 text-sm leading-relaxed"; note.setAttribute("role", "status");
    const availability = document.createElement("p"); availability.className = "mt-3 text-sm leading-relaxed";
    availability.setAttribute("role", "status");
    function showAvailability(limited: boolean) {
      availability.hidden = !limited;
      availability.textContent = limited ? "Limited private preview available. Other qualities are still processing. Publishing is not available yet." : "";
    }
    showAvailability(videos.hasEarlyPreview(block.videoId));
    const renew = document.createElement("button"); renew.type = "button"; renew.className = "cms-action mt-3"; renew.dataset.tone = "secondary";
    renew.textContent = "Refresh private playback"; renew.setAttribute("aria-label", `Refresh private playback${block.caption ? `: ${block.caption}` : ""}`);
    figure.append(video);
    const player = createFilmPlayer(video, { controls: "below" });
    let disposed = false;
    let hasSource = false;
    function setSource(playbackUrl: string, posterUrl?: string, preserve = false) {
      player.element.hidden = false; hasSource = true;
      player.setSource(playbackUrl, { preserve, poster: posterUrl || "" });
      note.textContent = preserve ? "Private playback refreshed. Your draft and playback position are kept." : "";
    }
    const unavailable = () => {
      note.textContent = "Private playback may have expired. Choose Refresh private playback to continue without reloading or losing your draft.";
    };
    video.addEventListener("playback-unavailable", unavailable);
    renew.addEventListener("click", async () => {
      renew.disabled = true; note.textContent = "Refreshing private playback…";
      try {
        const fresh = await requestPublishing<{ playbackUrl: string; posterUrl?: string }>(`/videos/${encodeURIComponent(block.videoId)}/preview`);
        if (disposed) return;
        playback.set(block.videoId, fresh);
        setSource(fresh.playbackUrl, fresh.posterUrl, true);
      } catch (error) { if (!disposed) note.textContent = `${message(error)} Check the processing status below, then try Refresh private playback again.`; }
      finally { if (!disposed) renew.disabled = false; }
    });
    const source = playback.get(block.videoId) || block;
    if (source.playbackUrl) setSource(source.playbackUrl, source.posterUrl);
    else { player.element.hidden = true; note.textContent = "Video is uploading or processing. When it is ready, choose Refresh private playback."; }
    previewVideoUpdates.add((state) => {
      if (state.id !== block.videoId) return;
      showAvailability(state.status === "processing" && state.previewReady === true);
      // Background processing checks never rebuild or reset an already playing preview.
      if (!hasSource && state.playbackUrl) setSource(state.playbackUrl, state.posterUrl);
    });
    figure.append(player.element, availability, note, renew);
    previewCleanups.push(() => { disposed = true; video.removeEventListener("playback-unavailable", unavailable); player.dispose(); });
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
        body.append(figure);
        if (block.type === "image") {
          if (block.url) { const image = document.createElement("img"); image.src = block.url; image.alt = block.alt; figure.append(image); }
          else { const note = document.createElement("p"); note.textContent = "Image attached. Preview is temporarily unavailable."; figure.append(note); }
        } else videoPreview(block, figure);
        if (block.caption) { const caption = document.createElement("figcaption"); caption.textContent = block.caption; figure.append(caption); }
      }
    }
  }
  previewButton.addEventListener("click", () => {
    closeCommands();
    preview = !preview; previewButton.setAttribute("aria-pressed", String(preview));
    previewButton.textContent = preview ? "Back to writing" : "Preview";
    get("post-writing").hidden = preview; get("post-preview").hidden = !preview;
    closeMedia();
    if (preview) renderPreview(); else { clearPreview(); editor.focus(); }
  });
  for (const size of ["desktop", "mobile"] as const) get(`preview-${size}`).addEventListener("click", () => {
    get("post-preview").dataset.previewSize = size;
    get("preview-desktop").setAttribute("aria-pressed", String(size === "desktop"));
    get("preview-mobile").setAttribute("aria-pressed", String(size === "mobile"));
  });
  get("post-download").addEventListener("click", () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify({ postId: id, basedOnRevision: post.revision, ...payload() }, null, 2)], { type: "application/json" }));
    const link = document.createElement("a"); link.href = url; link.download = "anya-local-draft.json";
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  window.addEventListener("beforeunload", (event) => { if (!deleted && (dirty() || autoSaving || busy || imageUploading || videos.uploading)) event.preventDefault(); });
  window.addEventListener("pagehide", () => { ready = false; clearTimeout(pendingSave); closeLibrary?.(); clearPreview(); destroyCommands(); videos.destroy(); editor?.unmount(); });
  void load();
}

function inlineLabel(content: BodyBlock["content"]): string {
  if (!Array.isArray(content)) return "";
  return content.map(part => "text" in part ? part.text : "content" in part
    ? (part.content as { text?: string }[]).map(item => item.text || "").join("") : "").join("");
}
