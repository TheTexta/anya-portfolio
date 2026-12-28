import { contactLinkErrors, defaultContact, missingContactLinks } from "../lib/cms/contact";
import { parseContact, parseDocument, safeLink, type PortfolioDocument, type PortfolioRecord } from "../lib/cms/content";
import type { WorkIndex } from "../lib/cms/biography-links";
import {
  homepageHistory, homepageWriteUncertain, requestHomepage, requestHomepageHistoryVersion, requestHomepageReview,
  type HomepageReview, type HomepageState,
} from "./homepage-api";
import { mountBiography } from "./homepage-biography";
import { byId, renderContactCopy } from "./homepage-dom";
import { homepageSlots, mountPlacements, type PlacementPreview } from "./homepage-placements";
import { mountResume, type ResumeChange } from "./homepage-resume";
import { message, PublishingError } from "./publishing-api";
import "./publishing-home";

const AUTOSAVE_DELAY = 600;

if (document.querySelector("#portfolio-editor")) {
  const recovery = byId("homepage-recovery");
  const retry = byId<HTMLButtonElement>("homepage-retry");
  const download = byId<HTMLButtonElement>("homepage-export");
  const history = byId<HTMLButtonElement>("homepage-history");
  let editor: ReturnType<typeof initialize> | undefined;
  function openEditor(state: HomepageState) {
    retry.textContent = "Check latest saved version";
    download.hidden = false;
    editor = initialize(state);
  }
  mountHistory(history, () => editor, openEditor);
  const start = async () => {
    retry.disabled = true;
    history.disabled = true;
    try {
      openEditor(await requestHomepage());
    } catch (error) {
      byId("editor-status").textContent = "The editor could not load the saved homepage.";
      byId("homepage-error").textContent = message(error);
      recovery.hidden = false;
      retry.textContent = "Retry loading homepage";
      download.hidden = true;
      history.disabled = error instanceof PublishingError && [401,403].includes(error.status);
      if (!history.disabled) byId("editor-status").textContent += " Open History to check earlier revisions.";
    } finally {
      retry.disabled = false;
    }
  };
  retry.onclick = () => { void start(); };
  void start();
}

function initialize(initialState: HomepageState) {
  const { index, previews }: { index: WorkIndex | null; previews: PlacementPreview[] | null } =
    JSON.parse(byId("editor-data").textContent ?? "null");
  const form = byId("homepage-fields");
  const status = byId("editor-status");
  const recovery = byId("homepage-recovery");
  const publish = byId<HTMLButtonElement>("publish");
  const save = byId<HTMLButtonElement>("save-homepage");
  const historyButton = byId<HTMLButtonElement>("homepage-history");
  const preview = byId<HTMLButtonElement>("preview-homepage");
  const contactFields = byId("contact-fields");
  const contactMessage = byId<HTMLTextAreaElement>("contact-message");
  const contactEmail = byId<HTMLInputElement>("contact-email");
  const contactLinkedIn = byId<HTMLInputElement>("contact-linkedin");
  const getContact = () => ({ message: contactMessage.value, email: contactEmail.value, linkedin: contactLinkedIn.value });

  let state = initialState;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving: Promise<boolean> | undefined;
  let busy = false;
  let recoveryRequired = "";
  let reviewedContact: ResumeChange["contact"] | undefined;
  let rejected = "";
  let notice = "";
  const biography = mountBiography(state.draft.document, index, changed);
  const placements = mountPlacements(index, previews, changed);
  const resume = mountResume(getContact, changeResume);

  function loadContact(contact = defaultContact) {
    contactMessage.value = contact.message;
    contactEmail.value = contact.email;
    contactLinkedIn.value = contact.linkedin;
    renderContact();
  }

  function loadDraft() {
    biography.load(state.draft.document);
    placements?.load(homepageSlots(state.draft.document.caseStudies));
    loadContact(state.draft.document.contact);
  }

  function renderContact() {
    const contact = getContact();
    renderContactCopy(byId("contact-preview"), contact, state.hasResume);
    let invalid = "";
    try { parseContact(contact); } catch (error) { invalid = message(error); }
    const error = byId("contact-field-error");
    if (error.textContent !== invalid) error.textContent = invalid;
    const missing = missingContactLinks(contact.message, state.hasResume);
    const links = byId("contact-missing-links");
    if (links.dataset.words !== missing.join(",")) {
      links.dataset.words = missing.join(",");
      links.replaceChildren(...missing.map(word => {
        const item = document.createElement("li");
        item.textContent = contactLinkErrors[word];
        return item;
      }));
    }
    contactMessage.setAttribute("aria-invalid", String(missing.length > 0 || invalid.startsWith("Contact paragraph")));
    contactEmail.setAttribute("aria-invalid", String(invalid.includes("contact email")));
    contactLinkedIn.setAttribute("aria-invalid", String(invalid.includes("LinkedIn URL")));
  }

  function currentDocument(): PortfolioDocument {
    const previous = state.draft.document;
    const slots = placements?.read() ?? previous.caseStudies;
    const contact = getContact();
    return {
      ...biography.read(),
      ...(previous.caseStudies || slots?.some(slot => slot.slug || slot.label) ? { caseStudies: slots } : {}),
      ...(previous.contact || !same(contact, defaultContact) ? { contact } : {}),
      ...(previous.contactStills ? { contactStills: previous.contactStills } : {}),
    };
  }

  function validate(): { document: PortfolioDocument; error: "" } | { document: null; error: string } {
    try { return { document: parseDocument(currentDocument()), error: "" }; }
    catch (error) { return { document: null, error: message(error) }; }
  }

  const pendingDraft = (candidate: PortfolioDocument | null) => !candidate || fingerprint(candidate) !== fingerprint(state.draft.document);
  const pendingPublic = (candidate: PortfolioDocument) => fingerprint(candidate) !== fingerprint(state.published.document);

  function render() {
    const candidate = validate();
    const dirty = pendingDraft(candidate.document);
    const unpublished = candidate.document && pendingPublic(candidate.document);
    const missing = missingContactLinks(getContact().message, state.hasResume).map(word => contactLinkErrors[word]).join(" ");
    save.disabled = busy || Boolean(saving || recoveryRequired || candidate.error || !dirty);
    publish.disabled = busy || Boolean(recoveryRequired || rejected || candidate.error || missing || !unpublished);
    historyButton.disabled = busy;
    preview.disabled = busy;
    form.inert = busy;
    resume?.refresh(state, busy || Boolean(recoveryRequired));
    const nextStatus = recoveryRequired ? "Publication paused. Download your local copy or check the latest saved version."
      : rejected || candidate.error
      || (busy ? "Working on your request…"
        : saving ? "Saving private draft…"
        : dirty ? "Unsaved edits. Saving privately soon."
        : notice || (unpublished ? "Draft saved privately." : "The saved draft matches the live homepage."))
      + (missing ? ` ${missing} Publication is paused until the required links are in place.` : "");
    if (status.textContent !== nextStatus) status.textContent = nextStatus;
    const revisions = `Saved draft revision ${state.draft.revision} · Live revision ${state.published.revision}`;
    if (byId("homepage-revisions").textContent !== revisions) byId("homepage-revisions").textContent = revisions;
    recovery.hidden = !recoveryRequired;
    if (byId("homepage-error").textContent !== recoveryRequired) byId("homepage-error").textContent = recoveryRequired;
  }

  function schedule() {
    clearTimeout(timer);
    const candidate = validate();
    if (!busy && !saving && !rejected && !recoveryRequired && candidate.document && pendingDraft(candidate.document)) {
      timer = setTimeout(() => { void saveDraft(); }, AUTOSAVE_DELAY);
    }
  }

  function changed() {
    rejected = "";
    notice = "";
    render();
    schedule();
  }

  function pauseOnWriteError(error: unknown) {
    if (homepageWriteUncertain(error)) recoveryRequired = message(error);
  }

  function saveDraft() {
    clearTimeout(timer);
    if (saving) return saving;
    const candidate = validate();
    if (recoveryRequired || !candidate.document) return Promise.resolve(false);
    if (!pendingDraft(candidate.document)) return Promise.resolve(true);
    const sentFingerprint = fingerprint(candidate.document);
    const request = requestHomepage({ action: "save", revision: state.draft.revision, document: candidate.document });
    rejected = "";
    saving = request.then(next => {
      state = next;
      return true;
    }).catch((error: unknown) => {
      pauseOnWriteError(error);
      const current = validate().document;
      if (!recoveryRequired && current && fingerprint(current) === sentFingerprint) rejected = message(error);
      return false;
    }).finally(() => {
      saving = undefined;
      renderContact();
      render();
      schedule();
    });
    render();
    return saving;
  }

  function startBusy() {
    busy = true;
    clearTimeout(timer);
    render();
  }

  function stopBusy() {
    busy = false;
    render();
    schedule();
  }

  function exportDraft() {
    const url = URL.createObjectURL(new Blob(
      [JSON.stringify({ savedRevision: state.draft.revision, document: currentDocument(), reviewedContact }, null, 2)],
      { type: "application/json" },
    ));
    const link = document.createElement("a");
    link.href = url;
    link.download = "anya-homepage-recovery.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  contactFields.addEventListener("input", () => { renderContact(); changed(); });
  save.addEventListener("click", () => { void saveDraft(); });
  byId("homepage-export").addEventListener("click", exportDraft);
  byId("homepage-history-export").addEventListener("click", exportDraft);

  const review = byId<HTMLDialogElement>("homepage-review");
  const confirm = byId<HTMLButtonElement>("homepage-publish-confirm");
  const reviewCancel = review.querySelector<HTMLButtonElement>("form button");
  const reviewSectionsList = byId("homepage-review-sections");
  const reviewBiography = byId("homepage-review-biography");
  const reviewBiographyList = reviewBiography.querySelector("dl")!;
  const reviewError = byId("homepage-review-error");
  let reviewed: HomepageReview | undefined;
  publish.addEventListener("click", async () => {
    if (publish.disabled || busy || recoveryRequired) return;
    startBusy();
    try {
      if (saving && !await saving) return;
      if (!await saveDraft() || !pendingPublic(state.draft.document)) return;
      reviewed = undefined;
      confirm.disabled = true;
      reviewSectionsList.replaceChildren();
      reviewBiography.hidden = true;
      reviewError.textContent = "";
      review.showModal();
      const current = await requestHomepageReview();
      if (!review.open) return;
      if (current.revision !== state.draft.revision || current.publishedRevision !== state.published.revision) {
        recoveryRequired = "The homepage changed in another tab. Check the latest saved version before publishing.";
        throw new Error(recoveryRequired);
      }
      const changedSections = reviewSections(state.draft.document, state.published.document, current.selected);
      reviewSectionsList.replaceChildren(...changedSections.map(text => {
        const item = document.createElement("li");
        item.textContent = text;
        return item;
      }));
      reviewBiographyList.replaceChildren(...current.biography.map(({ phrase, before, after }) => {
        const group = document.createElement("div");
        const name = document.createElement("dt");
        name.className = "font-medium";
        name.textContent = phrase;
        const outcome = document.createElement("dd");
        outcome.textContent = after === null ? `Link removed. Previous destination: ${before}`
          : before === null ? `New destination: ${after}`
          : before !== after ? `Changed from ${before} to ${after}` : after;
        group.append(name, outcome);
        return group;
      }));
      reviewBiography.hidden = current.biography.length === 0;
      reviewed = current;
      confirm.disabled = false;
    } catch (error) {
      if (review.open) reviewError.textContent = message(error);
    } finally {
      stopBusy();
      if (!review.open) (recoveryRequired ? byId("homepage-retry") : publish.disabled ? historyButton : publish).focus();
    }
  });

  review.addEventListener("close", () => {
    if (!review.open) (recoveryRequired ? byId("homepage-retry") : publish.disabled ? historyButton : publish).focus();
  });
  review.addEventListener("cancel", event => { if (busy) event.preventDefault(); });
  confirm.addEventListener("click", async () => {
    if (!reviewed || busy || recoveryRequired) return;
    startBusy();
    confirm.disabled = true;
    if (reviewCancel) reviewCancel.disabled = true;
    try {
      state = await requestHomepage({
        action: "publish", revision: reviewed.revision, publishedRevision: reviewed.publishedRevision,
        catalogueRevision: reviewed.catalogueRevision,
      });
      reviewed = undefined;
      notice = "Published.";
      renderContact();
      review.close();
    } catch (error) {
      pauseOnWriteError(error);
      if (error instanceof PublishingError && error.status === 412) reviewed = undefined;
      reviewError.textContent = message(error);
    } finally {
      confirm.disabled = !reviewed || Boolean(recoveryRequired);
      if (reviewCancel) reviewCancel.disabled = false;
      stopBusy();
    }
  });

  const recoveryDialog = byId<HTMLDialogElement>("homepage-recovery-dialog");
  const recoveryStatus = byId("homepage-recovery-status");
  const comparison = byId("homepage-recovery-comparison");
  const loadLatest = byId<HTMLButtonElement>("homepage-load-latest");
  let latest: HomepageState | undefined;
  byId<HTMLButtonElement>("homepage-retry").onclick = async () => {
    if (recoveryDialog.open) return;
    latest = undefined;
    loadLatest.disabled = true;
    comparison.hidden = true;
    recoveryStatus.textContent = "Checking the latest saved draft…";
    recoveryDialog.showModal();
    try {
      const next = await requestHomepage();
      if (!recoveryDialog.open) return;
      latest = next;
      recoveryStatus.textContent = `Saved draft revision ${next.draft.revision} · Live revision ${next.published.revision}`;
      byId("homepage-latest-draft").textContent = readable(next.draft.document);
      byId("homepage-local-draft").textContent = readable(currentDocument()) + (reviewedContact
        ? `\n\nContact from the résumé review\n${reviewedContact.message}\n${reviewedContact.email}\n${reviewedContact.linkedin}` : "");
      comparison.hidden = false;
      loadLatest.disabled = false;
    } catch (error) { recoveryStatus.textContent = message(error); }
  };
  loadLatest.addEventListener("click", () => {
    if (!latest) return;
    state = latest;
    reviewedContact = undefined;
    recoveryRequired = "";
    rejected = "";
    notice = "Latest saved homepage loaded.";
    loadDraft();
    recoveryDialog.close();
    render();
    historyButton.focus();
  });

  const previewDialog = byId<HTMLDialogElement>("homepage-preview-dialog");
  const viewport = byId("homepage-preview-container");
  const previewStatus = byId("homepage-preview-status");
  const desktop = byId("homepage-desktop");
  const mobile = byId("homepage-mobile");
  function resizePreview(size: "desktop" | "mobile") {
    viewport.dataset.previewSize = size;
    desktop.setAttribute("aria-pressed", String(size === "desktop"));
    mobile.setAttribute("aria-pressed", String(size === "mobile"));
  }
  desktop.addEventListener("click", () => resizePreview("desktop"));
  mobile.addEventListener("click", () => resizePreview("mobile"));
  let closePreview: (() => void) | undefined;
  preview.addEventListener("click", async () => {
    if (previewDialog.open) return;
    closePreview?.();
    const draft = previewDocument(currentDocument());
    const stage = document.createElement("div");
    viewport.replaceChildren(stage);
    resizePreview(matchMedia("(max-width: 639px)").matches ? "mobile" : "desktop");
    previewStatus.textContent = "Loading private preview…";
    previewDialog.showModal();
    try {
      const { showHomePreview, closeHomePreview } = await import("./home-preview");
      if (!stage.isConnected) return;
      closePreview = () => closeHomePreview(stage);
      await showHomePreview(stage, draft);
      if (stage.isConnected) previewStatus.textContent = "";
    } catch {
      if (stage.isConnected) previewStatus.textContent = "Couldn’t load the private preview. Close it and try again.";
    }
  });
  previewDialog.addEventListener("close", () => {
    if (previewDialog.open) return;
    closePreview?.();
    closePreview = undefined;
    viewport.replaceChildren();
  });

  async function changeResume(change: ResumeChange) {
    if (busy || recoveryRequired) throw new Error("Check the latest saved version before updating the résumé.");
    startBusy();
    try {
      // The résumé request carries the reviewed Contact only. Pending homepage
      // edits must not be part of this publication operation.
      if (saving) await saving;
      if (recoveryRequired) throw new Error(recoveryRequired);
      if (state.hasResume !== (change.kind !== "first")) {
        throw new Error("The live résumé changed. Close this review and check the current PDF.");
      }
      const body = new FormData();
      body.set("action", change.kind === "withdraw" ? "withdraw" : "resume");
      body.set("revision", String(state.draft.revision));
      body.set("publishedRevision", String(state.published.revision));
      body.set("contact", JSON.stringify(change.contact));
      if ("file" in change) body.set("file", change.file);
      state = await requestHomepage(body);
      if (change.kind !== "replace") loadContact(state.draft.document.contact);
      else renderContact();
    } catch (error) {
      pauseOnWriteError(error);
      if (recoveryRequired && change.kind !== "replace") reviewedContact = change.contact;
      throw error;
    } finally { stopBusy(); }
  }

  window.addEventListener("beforeunload", event => {
    if (busy || saving || reviewedContact || pendingDraft(validate().document) || resume?.pending()) event.preventDefault();
  });
  loadDraft();
  render();
  return {
    currentDocument,
    hasUnsavedEdits: () => pendingDraft(validate().document),
    paused: () => Boolean(recoveryRequired),
    async restore(sourceRevision: number) {
      startBusy();
      try {
        if (saving && !await saving) throw new Error("The save was not confirmed. Check the latest saved version.");
        state = await requestHomepage({ action: "restore", revision: state.draft.revision, sourceRevision });
        rejected = "";
        notice = "Revision restored as a private draft.";
        loadDraft();
      } catch (error) {
        pauseOnWriteError(error);
        throw error;
      } finally {
        stopBusy();
      }
    },
  };
}

function same(first: unknown, second: unknown) { return JSON.stringify(first) === JSON.stringify(second); }

function previewDocument(draft: PortfolioDocument): PortfolioDocument {
  // A link still being entered appears as plain text in the private preview.
  const links = draft.links.flatMap(link => {
    try { return [{ ...link, href: safeLink(link.href) }]; }
    catch { return []; }
  });
  const ids = new Set(links.map(link => link.id));
  return {
    ...draft,
    links,
    segments: draft.segments.map(segment => segment.linkId && !ids.has(segment.linkId) ? { text: segment.text } : segment),
  };
}

function biographyFields(doc: PortfolioDocument) {
  return [doc.segments, [...doc.links].sort((a, b) => a.id.localeCompare(b.id))];
}

function fingerprint(doc: PortfolioDocument) {
  return JSON.stringify([biographyFields(doc), homepageSlots(doc.caseStudies), doc.contact ?? defaultContact, doc.contactStills ?? []]);
}

function reviewSections(draft: PortfolioDocument, live: PortfolioDocument, selected: HomepageReview["selected"]) {
  const changed: string[] = [];
  if (!same(biographyFields(draft), biographyFields(live))) {
    changed.push("Biography: the revised paragraph will replace the live biography.");
  }
  if (!same(homepageSlots(draft.caseStudies), homepageSlots(live.caseStudies))) {
    const visible = selected.map(({ title, label }) => `${title}${label ? ` (${label})` : ""}`);
    changed.push(visible.length ? `Selected work: ${visible[0]} leads${visible.length > 1 ? `, followed by ${visible.slice(1).join(", ")}` : ""}. Unavailable projects are omitted.`
      : "Selected work: none of these placements will show on the homepage.");
  }
  const contact = draft.contact ?? defaultContact;
  if (!same(contact, live.contact ?? defaultContact)) {
    changed.push(`Contact: “${contact.message}” Email: ${contact.email}. LinkedIn: ${contact.linkedin}`);
  }
  if (!same(draft.contactStills ?? [], live.contactStills ?? [])) {
    changed.push("Retained Contact stills: restores the recorded selection. The gallery stays hidden.");
  }
  return changed;
}

function readable(doc: PortfolioDocument) {
  const urls = new Map(doc.links.map(link => [link.id, link.href]));
  const biography = doc.segments.map(segment => segment.text + (segment.linkId ? ` [${urls.get(segment.linkId) ?? ""}]` : "")).join("");
  const placements = homepageSlots(doc.caseStudies).map(({ slug, label }, i) =>
    `${i + 1}. ${slug ?? "Not featured"}${label ? ` (${label})` : ""}`).join("\n");
  const contact = doc.contact ?? defaultContact;
  return `Biography\n${biography}\n\nSelected work\n${placements}\n\nContact\n${contact.message}\n${contact.email}\n${contact.linkedin}`;
}

function mountHistory(
  historyButton: HTMLButtonElement,
  getEditor: () => ReturnType<typeof initialize> | undefined,
  openEditor: (state: HomepageState) => void,
) {
  const history = byId<HTMLDialogElement>("homepage-history-dialog");
  const historySelect = byId<HTMLSelectElement>("homepage-history-version");
  const historyControls = byId("homepage-history-controls");
  const historyComparison = byId("homepage-history-comparison");
  const historyStatus = byId("homepage-history-status");
  const historyPageStatus = byId("homepage-history-page-status");
  const historyMore = byId<HTMLButtonElement>("homepage-history-more");
  const restore = byId<HTMLButtonElement>("homepage-history-restore");
  const historyClose = history.querySelector<HTMLButtonElement>("form button");
  let before: number | null = null;
  let historySession = 0;
  let historyRequest = 0;
  let source: PortfolioRecord | undefined;
  let unreadableRevision: number | undefined;
  let restoring = false;

  function restoreWarning(editor: ReturnType<typeof initialize> | undefined) {
    if (!editor) return unreadableRevision === undefined
      ? "Close History and retry loading the homepage before restoring."
      : `Restoring creates a new draft. Revision ${unreadableRevision} stays in history.`;
    if (editor.paused()) return "Check the latest saved version before restoring.";
    return editor.hasUnsavedEdits() ? "Restoring replaces your unsaved edits. Download a copy first if you want to keep them." : "";
  }

  async function showRevision() {
    const request = ++historyRequest;
    const opened = historySession;
    const selected = Number(historySelect.value);
    const active = () => history.open && opened === historySession && request === historyRequest;
    source = undefined;
    historyComparison.hidden = true;
    restore.disabled = true;
    byId("homepage-history-warning").textContent = "";
    historyStatus.textContent = "Loading comparison…";
    try {
      const version = await requestHomepageHistoryVersion(selected);
      if (!active()) return;
      source = version;
      byId("homepage-history-selected").textContent = readable(source.document);
      const editor = getEditor();
      byId("homepage-history-current").textContent = editor ? readable(editor.currentDocument()) : "The editor could not load the current draft.";
      byId("homepage-history-warning").textContent = restoreWarning(editor);
      historyStatus.textContent = "";
      historyComparison.hidden = false;
      restore.disabled = editor ? editor.paused() : unreadableRevision === undefined;
    } catch (error) {
      if (!active()) return;
      if (!getEditor() && historySelect.selectedIndex === 0 && error instanceof PublishingError && error.status === 422) {
        unreadableRevision = selected;
      }
      historyStatus.textContent = message(error);
    }
  }

  async function loadHistoryPage() {
    const opened = historySession;
    const active = () => history.open && opened === historySession;
    historyMore.disabled = true;
    historyPageStatus.textContent = "Loading saved revisions…";
    try {
      const page = await homepageHistory(before);
      if (!active()) return;
      const first = !historySelect.options.length;
      historySelect.append(...page.versions.map(item => new Option(
        `Revision ${item.revision}${item.updated_at ? ` · ${new Date(item.updated_at).toLocaleString()}` : ""}`,
        String(item.revision),
      )));
      before = page.nextBefore;
      historyMore.hidden = before === null;
      historyMore.textContent = "Older versions";
      historyControls.hidden = !historySelect.options.length;
      historyPageStatus.textContent = historyControls.hidden ? "No saved revisions yet." : "";
      if (first && !historyControls.hidden) {
        historySelect.disabled = true;
        try { await showRevision(); }
        finally { if (active()) historySelect.disabled = false; }
      }
    } catch (error) {
      if (!active()) return;
      historyPageStatus.textContent = message(error);
      historyMore.textContent = "Try again";
      historyMore.hidden = false;
    } finally {
      if (active()) historyMore.disabled = false;
    }
  }

  historyButton.addEventListener("click", () => {
    if (history.open) return;
    historySession++;
    before = null;
    source = undefined;
    unreadableRevision = undefined;
    byId("homepage-history-export").hidden = !getEditor();
    historySelect.replaceChildren();
    historyControls.hidden = true;
    historyMore.hidden = true;
    historyStatus.textContent = "";
    history.showModal();
    void loadHistoryPage();
  });
  historyMore.addEventListener("click", loadHistoryPage);
  historySelect.addEventListener("change", showRevision);
  history.addEventListener("close", () => { if (!history.open) historyButton.focus(); });
  history.addEventListener("cancel", event => { if (restoring) event.preventDefault(); });
  restore.addEventListener("click", async () => {
    const editor = getEditor();
    if (!source || restoring || editor?.paused()) return;
    const sourceRevision = source.revision;
    restoring = true;
    restore.disabled = true;
    historySelect.disabled = true;
    if (historyClose) historyClose.disabled = true;
    try {
      if (editor) await editor.restore(sourceRevision);
      else if (unreadableRevision !== undefined) {
        openEditor(await requestHomepage({action:"restore", revision:unreadableRevision, sourceRevision}));
      } else return;
      history.close();
    } catch (error) {
      if (!editor) unreadableRevision = undefined;
      historyStatus.textContent = message(error);
      restore.disabled = !editor || editor.paused();
    } finally {
      restoring = false;
      historySelect.disabled = false;
      if (historyClose) historyClose.disabled = false;
    }
  });
}
