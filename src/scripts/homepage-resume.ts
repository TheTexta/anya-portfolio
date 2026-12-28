import { contactLinkErrors, defaultContact, missingContactLinks } from "../lib/cms/contact";
import { parseContact, type ContactContent } from "../lib/cms/content";
import type { HomepageState } from "./homepage-api";
import { byId, renderContactCopy } from "./homepage-dom";
import { message } from "./publishing-api";

export type ResumeChange =
  | { kind: "first" | "replace"; file: File; contact: ContactContent }
  | { kind: "withdraw"; contact: ContactContent };

export function mountResume(getContact: () => ContactContent, commit: (change: ResumeChange) => Promise<void>) {
  const form = document.querySelector<HTMLFormElement>("#resume-form");
  if (!form) return;
  const fileInput = byId<HTMLInputElement>("resume-file");
  const upload = byId<HTMLButtonElement>("resume-upload");
  const withdraw = byId<HTMLButtonElement>("resume-withdraw");
  const preview = byId<HTMLAnchorElement>("resume-preview");
  const selected = byId<HTMLAnchorElement>("resume-selected-preview");
  const status = byId("resume-status");
  const dialog = byId<HTMLDialogElement>("resume-review");
  const contactInput = byId<HTMLTextAreaElement>("resume-review-contact");
  const confirm = byId<HTMLButtonElement>("resume-confirm");
  const cancel = dialog.querySelector<HTMLButtonElement>("form button");
  const reviewError = byId("resume-review-error");
  let state: HomepageState | undefined;
  let blocked = false;
  let pending = false;
  let selectedUrl: string | undefined;
  let review: { kind: "first" | "replace" | "withdraw"; contact: ContactContent; file?: File } | undefined;
  const file = () => fileInput.files?.[0];
  const valid = (file: File | undefined): file is File => Boolean(file &&
    (file.type === "application/pdf" || /\.pdf$/i.test(file.name)) && file.size > 0 && file.size <= 4 * 1024 * 1024);

  function refresh() {
    const available = Boolean(state?.hasResume);
    const stateLabel = byId("resume-state");
    const nextLabel = available ? "A résumé PDF is live." : "No résumé PDF is live.";
    if (stateLabel.textContent !== nextLabel) stateLabel.textContent = nextLabel;
    preview.hidden = !available;
    withdraw.hidden = !available;
    upload.textContent = available ? "Review replacement" : "Review résumé publication";
    fileInput.disabled = !state || pending;
    upload.disabled = !state || blocked || pending || !valid(file());
    withdraw.disabled = !state || blocked || pending;
  }

  function clearSelected() {
    if (selectedUrl) URL.revokeObjectURL(selectedUrl);
    selectedUrl = undefined;
    selected.removeAttribute("href");
    selected.hidden = true;
  }

  function chooseFile() {
    clearSelected();
    const candidate = file();
    byId("resume-file-name").textContent = candidate ? `Selected file: ${candidate.name}` : "";
    if (valid(candidate)) {
      selectedUrl = URL.createObjectURL(candidate);
      selected.href = selectedUrl;
      selected.hidden = false;
      status.textContent = "File selected. Open the review when you’re ready to publish it.";
    } else {
      status.textContent = candidate ? "Choose a PDF no larger than 4 MiB." : "";
    }
    refresh();
  }

  function reviewedContact() {
    if (!review) return;
    if (review.kind === "replace") return review.contact;
    const contact = { ...review.contact, message: contactInput.value };
    const hasResume = review.kind === "first";
    const defaultWording = contactInput.value.trim() === defaultContact.message;
    byId("resume-review-contact-help").textContent = hasResume
      ? "Use “email”, “LinkedIn” and “résumé” in custom copy. The supplied paragraph adds the link automatically."
      : defaultWording ? "The supplied paragraph returns to its wording without the PDF."
      : "Review the sentence without a PDF link. Keep “email” and “LinkedIn”.";
    renderContactCopy(byId("resume-review-preview"), contact, hasResume);
    try {
      const next = parseContact(contact);
      const missing = missingContactLinks(next.message, hasResume);
      reviewError.textContent = missing.map(word => contactLinkErrors[word]).join(" ");
      if (!missing.length) return next;
    } catch (error) {
      reviewError.textContent = message(error);
    }
  }

  function open(kind: "first" | "replace" | "withdraw", candidate?: File) {
    if (!state || blocked || pending || dialog.open) return;
    review = {
      kind,
      contact: kind === "replace" ? state.published.document.contact ?? defaultContact : getContact(),
      file: candidate,
    };
    const title = kind === "first" ? "Publish résumé and Contact" : kind === "replace" ? "Replace the résumé PDF" : "Unpublish résumé";
    const note = kind === "first" ? "The verified PDF and this Contact wording will go live together. Other homepage edits stay private."
      : kind === "replace" ? "The current PDF stays available until the replacement is verified. Contact and other homepage edits stay as they are."
      : "The public download and its Contact link will be removed together. The PDF stays in Media. Other homepage edits stay private.";
    byId("resume-review-title").textContent = title;
    confirm.textContent = title;
    byId("resume-review-note").textContent = note;
    byId("resume-review-file").textContent = candidate ? `Selected PDF: ${candidate.name}` : "";
    byId("resume-review-contact-field").hidden = kind === "replace";
    byId("resume-review-contact-help").textContent = "";
    byId("resume-review-preview").textContent = "";
    byId("resume-review-status").textContent = "";
    const destinations = byId("resume-review-destinations");
    destinations.hidden = kind === "replace";
    destinations.textContent = kind === "replace" ? "" : `Email: ${review.contact.email} · LinkedIn: ${review.contact.linkedin}`;
    reviewError.textContent = "";
    contactInput.value = review.contact.message;
    confirm.disabled = !reviewedContact();
    dialog.showModal();
  }

  fileInput.addEventListener("change", chooseFile);
  form.addEventListener("submit", event => {
    event.preventDefault();
    const candidate = file();
    if (valid(candidate)) open(state?.hasResume ? "replace" : "first", candidate);
  });
  withdraw.addEventListener("click", () => open("withdraw"));
  contactInput.addEventListener("input", () => { confirm.disabled = !reviewedContact(); });
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    const trigger = review?.kind === "withdraw" ? withdraw : upload;
    (trigger.hidden || trigger.disabled ? fileInput : trigger).focus();
    review = undefined;
  });
  dialog.addEventListener("cancel", event => { if (pending) event.preventDefault(); });
  confirm.addEventListener("click", async () => {
    if (!review || pending || blocked) return;
    const contact = reviewedContact();
    if (!contact) return;
    const { kind, file } = review;
    if (kind !== "withdraw" && !file) return;
    pending = true;
    confirm.disabled = true;
    contactInput.disabled = true;
    if (cancel) cancel.disabled = true;
    status.textContent = kind === "withdraw" ? "Unpublishing the résumé…" : "Uploading and verifying the PDF…";
    byId("resume-review-status").textContent = status.textContent;
    reviewError.textContent = "";
    refresh();
    try {
      if (kind === "withdraw") await commit({ kind, contact });
      else if (file) await commit({ kind, contact, file });
      const revision = state?.published.revision ?? 0;
      preview.href = `/api/publishing/resume?v=${revision}-${Date.now()}`;
      status.textContent = kind === "first" ? "Résumé and Contact published."
        : kind === "replace" ? "Résumé replaced." : "Résumé unpublished. The PDF remains in Media.";
      if (kind !== "withdraw") {
        fileInput.value = "";
        byId("resume-file-name").textContent = "";
        clearSelected();
      }
      dialog.close();
    } catch (error) {
      status.textContent = message(error);
      reviewError.textContent = status.textContent;
    } finally {
      pending = false;
      byId("resume-review-status").textContent = "";
      confirm.disabled = blocked;
      contactInput.disabled = false;
      if (cancel) cancel.disabled = false;
      refresh();
    }
  });
  window.addEventListener("pagehide", clearSelected);
  window.addEventListener("pageshow", event => { if (event.persisted && file()) chooseFile(); });
  return {
    refresh(next: HomepageState, pause: boolean) {
      state = next;
      blocked = pause;
      refresh();
    },
    pending: () => pending,
  };
}
