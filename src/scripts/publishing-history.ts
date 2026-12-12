import { message, requestPublishing } from "./publishing-api";

type HistoryPage = {
  versions: { revision: number; title: string; savedAt: string }[];
  nextBefore: number | null;
};

export function installHistory(path: string, current: () => number, restore: (revision: number) => Promise<void>) {
  const dialog = document.querySelector<HTMLDialogElement>("#post-history")!;
  const list = document.getElementById("history-list")!;
  const status = document.getElementById("history-status")!;
  const more = document.querySelector<HTMLButtonElement>("#history-more")!;
  const format = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" });
  let before: number | null = null;
  let generation = 0;
  let restoring = false;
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
        button.type = "button"; button.className = "publishing-button"; button.textContent = "Restore";
        button.setAttribute("aria-label", `Restore revision ${version.revision}`);
        button.onclick = async () => {
          if (restoring || !window.confirm(`Restore revision ${version.revision} as a new draft? Your current saved version will remain in history.`)) return;
          restoring = true; button.disabled = true; status.textContent = "Restoring draft…";
          try { await restore(version.revision); }
          catch (error) { status.textContent = message(error); restoring = false; button.disabled = false; }
        };
        row.append(description, button); list.append(row);
      }
      before = page.nextBefore;
      more.hidden = before === null; more.textContent = "Older versions";
      status.textContent = list.childElementCount ? "" : "No earlier drafts yet.";
    } catch (error) {
      if (request !== generation) return;
      status.textContent = message(error); more.textContent = "Try again"; more.hidden = false;
    } finally { if (request === generation) more.disabled = false; }
  }
  dialog.onclose = () => { generation++; };
  more.onclick = load;
  document.getElementById("post-history-open")!.onclick = () => {
    before = current(); more.hidden = true; list.replaceChildren();
    dialog.showModal(); void load();
  };
}
