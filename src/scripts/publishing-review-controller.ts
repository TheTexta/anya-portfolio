import { message, requestPublishing } from "./publishing-api";
import { describePublication, describePublicationImpact, type ProjectDraft, type PublicationImpact } from "./publishing-review";

export type DraftSnapshot = Readonly<{ value: ProjectDraft; serialized: string }>;
type EditorDraft = DraftSnapshot & {
  slug: string; revision: number; replacing: boolean; categoryName: string; problem: string;
};
type CheckedImpact = { value: PublicationImpact; serialized: string };
type ReviewSession = {
  readonly draft: Readonly<EditorDraft>;
  revision: number;
  impact?: CheckedImpact;
  confirming: boolean;
};

export function installPublicationReview({
  trigger, readDraft, saveDraft, publish, refresh,
}: {
  trigger: HTMLButtonElement;
  readDraft: () => EditorDraft | undefined;
  saveDraft: (draft: DraftSnapshot) => Promise<number | null>;
  publish: (revision: number, review: PublicationImpact["review"]) => Promise<void>;
  refresh: () => void;
}) {
  const dialog = document.querySelector<HTMLDialogElement>("#post-publish-review")!;
  const confirm = document.querySelector<HTMLButtonElement>("#post-publish-confirm")!;
  const retry = document.querySelector<HTMLButtonElement>("#publish-review-retry")!;
  const status = document.querySelector<HTMLElement>("#publish-review-status")!;
  const summary = document.querySelector<HTMLElement>("#publish-review-summary")!;
  const list = document.querySelector<HTMLElement>("#publish-review-impact")!;
  const suggestion = document.querySelector<HTMLElement>("#publish-review-suggestion")!;
  let session: ReviewSession | undefined;

  const isCurrent = (current: ReviewSession) => dialog.open && session === current;

  function checkDraft(current: ReviewSession) {
    const draft = readDraft();
    if (!draft || draft.slug !== current.draft.slug || draft.replacing !== current.draft.replacing
        || draft.revision !== current.revision || draft.serialized !== current.draft.serialized) {
      status.textContent = "The draft changed. Close this review and check it again before publishing.";
    } else if (draft.problem) {
      status.textContent = draft.problem;
    } else {
      return draft;
    }
    confirm.disabled = true;
    return undefined;
  }

  async function requestImpact({ draft }: ReviewSession): Promise<CheckedImpact> {
    const query = new URLSearchParams({ slug: draft.slug, category: draft.value.categoryId ?? "" });
    const value = await requestPublishing<PublicationImpact>(`/publication-impact?${query}`);
    return { value, serialized: JSON.stringify(value) };
  }

  function renderImpact(current: ReviewSession, impact: CheckedImpact) {
    const { value, slug, replacing } = current.draft;
    summary.textContent = describePublication(value, slug, impact.value.categoryName, replacing);
    const lines = describePublicationImpact(impact.value, slug, value.title);
    if (!lines.length) lines.push("No Selected work placements or Biography links change.");
    list.replaceChildren(...lines.map(text => {
      const item = document.createElement("li");
      item.textContent = text;
      return item;
    }));
    list.hidden = false;
    current.impact = impact;
  }

  async function loadImpact(current: ReviewSession) {
    current.impact = undefined;
    confirm.disabled = retry.hidden = list.hidden = true;
    status.textContent = "Checking the live homepage…";
    try {
      const impact = await requestImpact(current);
      if (!isCurrent(current)) return;
      renderImpact(current, impact);
      status.textContent = "";
      confirm.disabled = !checkDraft(current);
    } catch (error) {
      if (!isCurrent(current)) return;
      status.textContent = `Couldn’t check the live homepage. ${message(error)}`;
      retry.hidden = false;
    }
  }

  trigger.addEventListener("click", () => {
    if (dialog.open) return;
    const draft = readDraft();
    if (!draft || draft.problem) return;
    session = { draft, revision: draft.revision, confirming: false };
    summary.textContent = describePublication(draft.value, draft.slug, draft.categoryName, draft.replacing);
    suggestion.hidden = draft.value.blocks.length > 0;
    suggestion.textContent = "Suggestion: add body content if this project needs more than a title and credits.";
    confirm.textContent = draft.replacing ? "Update now" : "Publish now";
    void loadImpact(session);
    dialog.showModal();
    refresh();
  });
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    session = undefined;
    refresh();
    if (!trigger.disabled) trigger.focus();
  });
  retry.addEventListener("click", () => {
    if (!session || session.confirming || !checkDraft(session)) return;
    status.focus();
    void loadImpact(session);
  });
  confirm.addEventListener("click", async () => {
    const current = session;
    const reviewed = current?.impact;
    if (!current || !reviewed || !isCurrent(current) || current.confirming) return;
    const draft = checkDraft(current);
    if (!draft) return;
    current.confirming = confirm.disabled = true;
    try {
      const revision = await saveDraft(draft);
      if (!isCurrent(current)) return;
      if (revision === null) {
        dialog.close();
        return;
      }
      current.revision = revision;
      if (!checkDraft(current)) return;

      status.textContent = "Confirming the live homepage impact…";
      const latest = await requestImpact(current);
      if (!isCurrent(current) || !checkDraft(current)) return;
      if (latest.serialized !== reviewed.serialized) {
        renderImpact(current, latest);
        status.textContent = "The homepage impact changed. Review the updated details before publishing.";
        confirm.disabled = false;
        return;
      }
      dialog.close();
      await publish(revision, reviewed.value.review);
    } catch (error) {
      if (!isCurrent(current)) return;
      status.textContent = `Couldn’t verify the live homepage. ${message(error)}`;
      retry.hidden = false;
    } finally {
      current.confirming = false;
    }
  });

  return dialog;
}
