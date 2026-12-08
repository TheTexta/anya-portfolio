import {
  BlockNoteEditor, BlockNoteSchema, createBlockSpec, createHeadingBlockSpec, createParagraphBlockSpec,
} from "@blocknote/core";
import "@blocknote/core/style.css";
import { attachVideoPlayback } from "../lib/video-playback";
import { message, requestPublishing, safeLink, type WorkBlock, type WorkCategory, type WorkPost } from "./publishing-api";
import { fromBodyBlocks, textToInline, toBodyBlocks, type BodyBlock } from "./publishing-blocks";
import { VideoUploads, type VideoState } from "./publishing-videos";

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
      const missing = document.createElement("p"); missing.textContent = "Image attached. Preview will be available when the image service responds."; figure.append(missing);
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
    label.textContent = block.props.playbackUrl ? "Video ready — choose Preview to play." : "Original video attached — upload and processing status below.";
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
  let videoPolicy: { maxBytes: number; contentTypes: string[] } | undefined;
  let mediaPanelRequest = 0;
  let lastMessage = "Draft saved. Publish when you’re ready.";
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
    status.textContent = busy ? "Saving your changes…" : !category.value ? "Choose a category before saving or publishing this post."
      : changed ? "Unsaved changes. Save your draft to keep them private."
      : lastMessage;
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
  async function load() {
    get("post-retry").hidden = true;
    status.textContent = "Loading your draft…";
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
        domAttributes: { editor: { role: "textbox", "aria-label": "Post body", "aria-multiline": "true", spellcheck: "true" } },
        linkOptions: { isValidLink: (href: string) => Boolean(safeLink(href)) },
        pasteHandler: ({ event, defaultPasteHandler }) => {
          if (event.clipboardData?.files.length) { status.textContent = "Use Add image or Add video to upload a file."; return true; }
          return defaultPasteHandler({ prioritizeMarkdownOverHTML: false, plainTextAsMarkdown: false });
        },
      });
      editor.mount(get("post-body"));
      ["body-toolbar", "block-controls", "media-details", "post-link-form", "media-upload-panel"].forEach((name) => editor.registerPortalElement(get(name)));
      ready = true; saved = JSON.stringify(payload());
      editor.onChange(() => refresh()); editor.onSelectionChange(() => updateSelection());
      for (const block of post.blocks) if (block.type === "video") videos.track(block.videoId);
      for (const job of videos.recovered) {
        if (!editor.document.some((block) => block.type === "video" && block.props.videoId === job.id)) {
          insert({ type: "video", props: { videoId: job.id } });
        }
      }
      lastMessage = post.status === "published"
        ? "Published. Save edits privately, then choose Update published post to make them live."
        : "Draft saved. It is private until you publish.";
      get("post-writing").hidden = false; refresh();
      void videos.refresh();
    } catch (error) { status.textContent = message(error); get("post-retry").hidden = false; }
  }
  async function saveDraft(): Promise<boolean> {
    if (!dirty()) return true;
    const value = payload();
    if (!value.title) { status.textContent = "Add a title before saving."; title.focus(); return false; }
    if (!value.categoryId) { status.textContent = "Choose a category before saving your draft."; category.focus(); return false; }
    if (value.blocks.some((block) => block.type === "image" && !block.alt.trim())) {
      status.textContent = "Add an image description to every image before saving."; return false;
    }
    busy = true; refresh();
    try {
      const result = await requestPublishing<{ revision: number }>(path, "PUT", { ...value, revision: post.revision });
      post.revision = result.revision; post.title = value.title; post.categoryId = value.categoryId; post.blocks = value.blocks;
      saved = JSON.stringify(value);
      videos.draftSaved();
      lastMessage = post.status === "published" ? "Draft changes saved. Update the published post when you’re ready." : "Draft saved. It is private until you publish.";
      busy = false; refresh(); return true;
    } catch (error) { busy = false; refresh(); status.textContent = message(error); return false; }
  }
  saveButton.addEventListener("click", () => { if (!busy && !imageUploading) void saveDraft(); });
  publishButton.addEventListener("click", async () => {
    if (busy || !canPublish()) return;
    const missingAlt = payload().blocks.some((block) => block.type === "image" && !block.alt.trim());
    if (missingAlt) { status.textContent = "Add an image description to every image before publishing."; return; }
    if (!(await saveDraft())) return;
    busy = true; refresh(); status.textContent = "Publishing your saved post…";
    try {
      const result = await requestPublishing<{ revision: number }>(`${path}/publish`, "POST", { revision: post.revision });
      post.revision = result.revision; post.status = "published";
      lastMessage = "Published. Your post is live on the site.";
      busy = false; refresh();
    } catch (error) { busy = false; refresh(); status.textContent = message(error); }
  });
  unpublishButton.addEventListener("click", async () => {
    if (busy || !window.confirm("Unpublish this post? It will disappear from the public site, but your draft and media will be kept.")) return;
    busy = true; refresh(); status.textContent = "Unpublishing your post…";
    try {
      const result = await requestPublishing<{ revision: number }>(`${path}/unpublish`, "POST", { revision: post.revision });
      post.revision = result.revision; post.status = "draft";
      lastMessage = "Unpublished. Your draft and media are still here.";
      busy = false; refresh();
    } catch (error) { busy = false; refresh(); status.textContent = message(error); }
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
    if (event.dataTransfer?.files.length) { event.preventDefault(); event.stopPropagation(); status.textContent = "Use Add image or Add video to upload a file."; }
  }, true);
  // Tab moves to the next actual control instead of silently indenting an ordered body.
  get("post-body").addEventListener("keydown", (event) => { if (event.key === "Tab") event.stopPropagation(); }, true);
  get("block-link").addEventListener("click", () => {
    const selection = editor.prosemirrorState.selection;
    const existing = editor.getSelectedLinkUrl();
    if (selection.empty && !existing) { status.textContent = "Select the words you want to link, then choose Add or edit link."; editor.focus(); return; }
    linkSelection = selection.getBookmark(); linkDocument = editor.prosemirrorState.doc;
    get<HTMLInputElement>("post-link-url").value = existing || "";
    get("post-link-form").hidden = false; get<HTMLInputElement>("post-link-url").focus();
  });
  function restoreLinkSelection() {
    if (!linkSelection || !linkDocument?.eq(editor.prosemirrorState.doc)) {
      status.textContent = "The text changed while editing this link. Select the words and try again."; return false;
    }
    editor.prosemirrorView.dispatch(editor.prosemirrorState.tr.setSelection(linkSelection.resolve(editor.prosemirrorState.doc)));
    return true;
  }
  get<HTMLFormElement>("post-link-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const value = get<HTMLInputElement>("post-link-url").value.trim();
    if (!safeLink(value)) { status.textContent = "Use a full https:// or http:// link without credentials."; return; }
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

  async function openMedia(kind: "image" | "video", resumeId?: string) {
    const request = ++mediaPanelRequest;
    mediaKind = kind; resumeVideoId = resumeId;
    get("media-upload-panel").hidden = false;
    get("media-upload-heading").textContent = resumeId ? "Resume original video" : kind === "image" ? "Add image" : "Add original video";
    get("media-upload-help").textContent = kind === "image"
      ? "Choose a JPEG, PNG, or WebP image up to 4 MiB. It stays private until you publish."
      : resumeId ? "Reselect the exact original file used for this draft. Completed parts will not be uploaded again."
        : "Upload the original video, not an embed. The transfer can resume after an interruption; keep writing while it processes.";
    const input = get<HTMLInputElement>("post-media-file");
    input.accept = kind === "image" ? "image/jpeg,image/png,image/webp" : "video/*,.mov,.mp4,.m4v,.mkv,.webm";
    input.value = ""; get("media-upload-status").textContent = "";
    const start = get<HTMLButtonElement>("media-upload-start");
    start.disabled = kind === "video"; input.disabled = kind === "video"; videoPolicy = undefined;
    if (kind === "video") {
      get("media-upload-status").textContent = "Checking configured video formats and upload limit…";
      try {
        const policy = await requestPublishing<{ maxBytes: number; contentTypes: string[] }>("/video-policy");
        if (request !== mediaPanelRequest) return;
        if (!Number.isSafeInteger(policy.maxBytes) || policy.maxBytes <= 0 || !Array.isArray(policy.contentTypes) || !policy.contentTypes.length) {
          throw new Error("Video upload limits are unavailable. Ask the site owner to check the video service configuration.");
        }
        videoPolicy = policy; input.accept = policy.contentTypes.join(",");
        const unit = policy.maxBytes >= 1024 ** 3 ? "GiB" : "MiB";
        const size = new Intl.NumberFormat("en", { maximumFractionDigits: 1 }).format(policy.maxBytes / (unit === "GiB" ? 1024 ** 3 : 1024 ** 2));
        get("media-upload-status").textContent = `Up to ${size} ${unit}. Accepted formats: ${policy.contentTypes.join(", ")}.`;
        start.disabled = false; input.disabled = false; input.focus();
      } catch (error) { if (request === mediaPanelRequest) get("media-upload-status").textContent = message(error); }
    } else input.focus();
  }
  get("block-image").addEventListener("click", () => openMedia("image"));
  get("block-video").addEventListener("click", () => openMedia("video"));
  get("media-upload-cancel").addEventListener("click", () => { mediaPanelRequest++; get("media-upload-panel").hidden = true; editor.focus(); });
  get("media-upload-start").addEventListener("click", async () => {
    const file = get<HTMLInputElement>("post-media-file").files?.[0];
    if (!file || imageUploading) { get("media-upload-status").textContent = "Choose a file first."; return; }
    const start = get<HTMLButtonElement>("media-upload-start");
    start.disabled = true;
    if (mediaKind === "image") {
      if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || !file.size || file.size > 4 * 1024 * 1024) {
        get("media-upload-status").textContent = "Choose a JPEG, PNG, or WebP image no larger than 4 MiB."; start.disabled = false; return;
      }
      imageUploading = true; refresh(); get("media-upload-status").textContent = "Uploading and checking your image…";
      try {
        const body = new FormData(); body.set("file", file);
        const result = await requestPublishing<{ id: string; url: string }>("/images", "POST", body);
        insert({ type: "image", props: { assetId: result.id, url: result.url } });
        get("media-upload-status").textContent = "Image added. Give it an image description below the editor before publishing.";
        get<HTMLInputElement>("media-alt").focus();
      } catch (error) { get("media-upload-status").textContent = message(error); }
      finally { imageUploading = false; start.disabled = false; refresh(); }
    } else {
      if (!videoPolicy || file.size > videoPolicy.maxBytes || !videoPolicy.contentTypes.includes(file.type)) {
        get("media-upload-status").textContent = "Choose a video within the configured size limit and accepted formats shown above.";
        start.disabled = false; return;
      }
      get("media-upload-status").textContent = "Starting the original-video upload. You can keep writing.";
      try {
        // The manager attaches a durable video block before transferring the original bytes.
        await videos.upload(file, resumeVideoId);
        get("media-upload-status").textContent = "Original uploaded. Processing continues below; you can save your draft now.";
        resumeVideoId = undefined;
      } catch (error) { get("media-upload-status").textContent = message(error); }
      finally { start.disabled = false; refresh(); }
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
    preview = !preview; previewButton.setAttribute("aria-pressed", String(preview));
    previewButton.textContent = preview ? "Back to writing" : "Preview";
    get("post-writing").hidden = preview; get("post-preview").hidden = !preview;
    get("media-upload-panel").hidden = true;
    if (preview) renderPreview(); else { clearPreview(); editor.focus(); }
  });
  window.addEventListener("beforeunload", (event) => { if (dirty() || busy || imageUploading || videos.uploading) event.preventDefault(); });
  window.addEventListener("pagehide", () => { clearPreview(); videos.destroy(); editor?.unmount(); });
  void load();
}
