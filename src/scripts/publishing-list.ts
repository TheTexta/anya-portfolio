import { message, publicationState, PublishingError, requestPublishing, type WorkCategory, type WorkPost } from "./publishing-api";

type ListedPost = Omit<WorkPost, "blocks">;

if (document.getElementById("publishing-list")) initialize();

function initialize() {
  const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
  let posts: ListedPost[] = [];
  let mediaCleanupPending = false;
  let categories: WorkCategory[] = [];
  let creating = false;
  const title = get<HTMLInputElement>("new-post-title");
  const category = get<HTMLSelectElement>("new-post-category");
  const create = get<HTMLButtonElement>("new-post-submit");
  const filter = get<HTMLSelectElement>("post-filter");
  const review = get<HTMLDialogElement>("delete-post");
  const cancel = get<HTMLButtonElement>("delete-cancel");
  const confirm = get<HTMLButtonElement>("delete-confirm");
  const feedback = get("delete-status");
  let selected: ListedPost | undefined;
  let deleting = false;
  const needsRefresh = new Set<string>();

  function reviewDeletion(post: ListedPost) {
    if (creating || deleting || review.open || post.status !== "draft" || needsRefresh.has(post.id)) return;
    selected = post;
    get("delete-target").textContent = `“${post.title}” · /work/${post.slug} · Saved revision ${post.revision}`;
    feedback.textContent = "";
    confirm.disabled = false;
    cancel.textContent = "Cancel";
    review.showModal();
    cancel.focus();
  }
  review.addEventListener("cancel", (event) => { if (deleting) event.preventDefault(); });
  review.addEventListener("close", () => { selected = undefined; });
  cancel.addEventListener("click", () => review.close());
  confirm.addEventListener("click", async () => {
    const post = selected;
    if (!post || !review.open || deleting || confirm.disabled) return;
    deleting = true; cancel.disabled = true; confirm.disabled = true;
    feedback.textContent = "Deleting project…";
    try {
      const result = await requestPublishing<{ deletedId: string }>(`/posts/${encodeURIComponent(post.id)}/delete`, "POST", {
        revision: post.revision, slug: post.slug, confirm: "delete-permanently",
      });
      if (result?.deletedId !== post.id) throw new Error();
      posts = posts.filter((item) => item.id !== post.id);
      review.close();
      render();
      const status = get("posts-status");
      status.textContent = `Deleted “${post.title}”. ${status.textContent}`;
      status.focus();
    } catch (error) {
      needsRefresh.add(post.id);
      render();
      feedback.textContent = error instanceof PublishingError && error.status < 500
        ? error.message : "Deletion not confirmed. Reload the list to check whether the project is still there.";
      cancel.textContent = "Close";
    } finally {
      deleting = false; cancel.disabled = false;
      if (review.open) cancel.focus();
    }
  });

  function render() {
    const list = get("post-list"); list.replaceChildren();
    const visible = posts.filter((post) => filter.value === "all" || publicationState(post).value === filter.value);
    for (const post of visible) {
      const row = document.createElement("li"); row.className = "flex flex-wrap items-center justify-between gap-x-6 gap-y-3 py-5";
      const link = document.createElement("a"); link.href = `/admin/posts/${encodeURIComponent(post.id)}`;
      link.className = "cms-link cms-target cms-project-link min-w-0 flex-1 py-2 wrap-anywhere";
      link.textContent = post.title || "Untitled project";
      const info = document.createElement("div"); info.className = "flex flex-wrap items-center gap-x-5 gap-y-2 text-sm";
      const categoryName = document.createElement("span"); categoryName.textContent = categories.find((item) => item.id === post.categoryId)?.name || "Uncategorised";
      const state = document.createElement("span"); state.className = "border border-black px-2 py-1";
      state.textContent = publicationState(post).label;
      info.append(categoryName, state);
      if (needsRefresh.has(post.id)) {
        const note = document.createElement("span"); note.textContent = "Reload to check this project.";
        info.append(note);
      } else if (post.status === "draft" && Number.isSafeInteger(post.revision)) {
        const remove = document.createElement("button");
        remove.type = "button"; remove.className = "cms-link cms-target"; remove.textContent = "Delete";
        remove.setAttribute("aria-label", `Delete “${post.title}”`);
        remove.setAttribute("aria-haspopup", "dialog");
        remove.addEventListener("click", () => reviewDeletion(post));
        info.append(remove);
      }
      row.append(link, info); list.append(row);
    }
    list.hidden = !visible.length;
    const summary = visible.length ? `${visible.length} ${visible.length === 1 ? "project" : "projects"}.`
      : posts.length ? "No projects match this filter." : "No projects yet. Create your first draft above.";
    get("posts-status").textContent = mediaCleanupPending
      ? `${summary} Film cleanup is pending. Refresh this page in a few minutes.`
      : summary;
  }
  async function load() {
    get("posts-retry").hidden = true; get("posts-status").textContent = "Loading projects…";
    get("new-post-status").textContent = "Wait for project categories to load.";
    try {
      const [categoryResult, result] = await Promise.all([
        requestPublishing<{ categories: WorkCategory[] }>("/categories"),
        requestPublishing<{ posts: ListedPost[]; mediaCleanupPending: boolean }>("/posts"),
      ]);
      categories = categoryResult.categories; posts = result.posts; mediaCleanupPending = result.mediaCleanupPending;
      category.replaceChildren(new Option("Choose a category", ""));
      categories.forEach((item) => category.append(new Option(item.name, item.id)));
      category.disabled = !categories.length; create.disabled = !categories.length; filter.disabled = false; render();
      get("new-post-status").textContent = categories.length ? "" : "Add a category under Homepage → Project categories to create a project.";
    } catch (error) {
      get("posts-status").textContent = message(error); get("posts-retry").hidden = false;
      get("new-post-status").textContent = "Project categories could not load. Choose Try again below.";
    }
  }
  get("posts-retry").addEventListener("click", () => void load());
  filter.addEventListener("change", render);
  category.addEventListener("invalid", () => { get("new-post-status").textContent = "Choose a category before creating your draft."; });
  category.addEventListener("change", () => { get("new-post-status").textContent = category.value ? "" : "Choose a category before creating your draft."; });
  get<HTMLFormElement>("new-post-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    if (creating || !title.value.trim()) return;
    if (!category.value) { get("new-post-status").textContent = "Choose a category before creating your draft."; category.focus(); return; }
    creating = true; create.disabled = true; get("new-post-status").textContent = "Creating your private draft…";
    try {
      const result = await requestPublishing<{ id: string }>("/posts", "POST", { title: title.value.trim(), categoryId: category.value || null });
      window.location.assign(`/admin/posts/${encodeURIComponent(result.id)}`);
    } catch (error) {
      get("new-post-status").textContent = message(error); creating = false; create.disabled = false;
    }
  });
  void load();
}
