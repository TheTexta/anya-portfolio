import { message, requestPublishing, type WorkPost } from "./publishing-api";
import { describeDraft } from "./publishing-review";

type HistoryPage = {
  versions: { revision: number; title: string; savedAt: string }[];
  nextBefore: number | null;
};

export function installHistory(
  path: string, current: () => number, restore: (revision: number) => Promise<void>,
  draft: () => Pick<WorkPost, "title" | "categoryId" | "blocks" | "projectDetails">,
  categoryName: (id: string | null) => string,
) {
  const dialog = document.querySelector<HTMLDialogElement>("#post-history")!;
  const list = document.getElementById("history-list")!;
  const status = document.getElementById("history-status")!;
  const more = document.querySelector<HTMLButtonElement>("#history-more")!;
  const comparison = document.getElementById("history-comparison")!;
  const format = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" });
  let before: number | null = null;
  let generation = 0;
  let restoring = false;
  let comparing = 0;
  async function compare(sourceRevision: number) {
    const request = ++comparing;
    const opened = generation;
    status.textContent = "Loading comparison…"; comparison.hidden = true;
    try {
      const source = await requestPublishing<ReturnType<typeof draft>>(`${path}/history?revision=${sourceRevision}`);
      if (request !== comparing || opened !== generation || !dialog.open) return;
      document.getElementById("history-source-label")!.textContent = `Saved revision ${sourceRevision}`;
      document.getElementById("history-source")!.textContent = describeDraft(source, categoryName);
      document.getElementById("history-current")!.textContent = describeDraft(draft(), categoryName);
      comparison.hidden = false;
      comparison.focus();
      status.textContent = "Compared with your current editor, including unsaved edits. Restore does not publish.";
    } catch (error) { if (request === comparing && opened === generation) status.textContent = message(error); }
  }
  async function load() {
    const request = ++generation;
    more.disabled = true;
    status.textContent = "Loading versions…";
    try {
      const page = await requestPublishing<HistoryPage>(`${path}/history${before === null ? "" : `?before=${before}`}`);
      if (request !== generation) return;
      for (const version of page.versions) {
        const row = document.createElement("li");
        row.className = "flex flex-wrap items-center justify-between gap-3 border-t border-black py-3";
        const description = document.createElement("div");
        description.className = "min-w-0 flex-1 basis-48 break-words";
        const title = document.createElement("p");
        title.className = "font-medium";
        title.textContent = version.title;
        description.append(title, `Revision ${version.revision} · ${format.format(new Date(version.savedAt))}`);
        const button = document.createElement("button");
        button.type = "button"; button.className = "cms-action"; button.dataset.tone = "secondary"; button.textContent = "Restore";
        button.setAttribute("aria-label", `Restore revision ${version.revision}`);
        button.onclick = async () => {
          if (restoring || !window.confirm(`Restore revision ${version.revision} as a new draft? Your current saved version will remain in history.`)) return;
          restoring = true; button.disabled = true; status.textContent = "Restoring draft…";
          try { await restore(version.revision); }
          catch (error) { status.textContent = message(error); restoring = false; button.disabled = false; }
        };
        const compareButton = document.createElement("button");
        compareButton.type = "button"; compareButton.className = "cms-action"; compareButton.dataset.tone = "secondary"; compareButton.textContent = "Compare";
        compareButton.setAttribute("aria-label", `Compare revision ${version.revision}`);
        compareButton.onclick = () => void compare(version.revision);
        row.append(description, compareButton, button); list.append(row);
      }
      before = page.nextBefore;
      more.hidden = before === null; more.textContent = "Older versions";
      status.textContent = list.childElementCount ? "" : "No earlier drafts yet.";
    } catch (error) {
      if (request !== generation) return;
      status.textContent = message(error); more.textContent = "Try again"; more.hidden = false;
    } finally { if (request === generation) more.disabled = false; }
  }
  dialog.onclose = () => { generation++; comparing++; };
  more.onclick = load;
  document.getElementById("post-history-open")!.onclick = () => {
    before = current(); more.hidden = true; comparison.hidden = true; list.replaceChildren();
    dialog.showModal(); void load();
  };
}
