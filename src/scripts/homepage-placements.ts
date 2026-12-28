import type { WorkIndex } from "../lib/cms/biography-links";
import { caseStudyLabels, type CaseStudySlot } from "../lib/cms/content";
import { byId } from "./homepage-dom";

export type PlacementPreview = { slug: string; src: string; alt: string };

export function homepageSlots(slots?: CaseStudySlot[]) {
  return slots ?? caseStudyLabels.map((): CaseStudySlot => ({ label: "", slug: null }));
}

export function mountPlacements(index: WorkIndex | null, previews: PlacementPreview[] | null, changed: () => void) {
  const fields = document.querySelector<HTMLFieldSetElement>("#case-study-fields");
  if (!fields) return;
  const groups = index?.categories ?? [];
  const projects = new Map(groups.flatMap(group => group.posts.map(post => [post.slug, { ...post, category: group.name }])));
  const media = new Map(previews?.map(item => [item.slug, item]));
  const elements = [...fields.querySelectorAll<HTMLElement>("[data-study-slot]")].map((row, i) => ({
    select: byId<HTMLSelectElement>(`study-project-${i}`),
    label: byId<HTMLInputElement>(`study-label-${i}`),
    status: byId(`placement-status-${i}`),
    preview: row.querySelector<HTMLElement>("[data-placement-preview]"),
    actions: [...row.querySelectorAll<HTMLButtonElement>("[data-placement-action]")],
  }));
  const status = byId("case-study-status");
  const read = () => elements.map(({ select, label }) => ({ label: label.value.trim(), slug: select.value || null }));

  function render() {
    const slots = read();
    const lead = slots.findIndex(({ slug }) => slug && projects.has(slug));
    elements.forEach(({ status, preview, actions }, i) => {
      const slot = slots[i];
      if (!slot) return;
      const project = slot.slug ? projects.get(slot.slug) : undefined;
      status.textContent = project ? `${project.title} · ${project.category} · ${i === lead ? "Lead" : "Supporting"}`
        : slot.slug && index ? "Not published. This placement is omitted and will return if the project is republished."
        : slot.slug ? "Publication could not be checked. This selection is kept."
        : "No project selected.";
      if (preview && preview.dataset.slug !== (slot.slug ?? "")) {
        preview.dataset.slug = slot.slug ?? "";
        const still = slot.slug ? media.get(slot.slug) : undefined;
        preview.replaceChildren();
        if (still) {
          const image = document.createElement("img");
          image.className = "aspect-video w-full object-contain";
          image.loading = "lazy";
          image.alt = still.alt;
          image.addEventListener("error", () => image.replaceWith("Preview couldn’t load."));
          image.src = still.src;
          preview.append(image);
        } else if (project) {
          preview.textContent = previews ? "No preview image." : "Preview couldn’t load.";
        }
      }
      for (const action of actions) {
        action.disabled = action.dataset.placementAction === "up" ? !slot.slug || i === 0
          : action.dataset.placementAction === "down" ? !slot.slug || i === slots.length - 1
          : !slot.slug;
      }
    });
    const slugs = slots.flatMap(({ slug }) => slug ? [slug] : []);
    return slugs.length !== new Set(slugs).size ? "Choose a different project for each placement."
      : !index ? "Couldn’t load published projects. Reload to choose a project. Your saved selections are kept."
      : !projects.size ? "No projects are published yet."
      : "";
  }

  function load(slots: CaseStudySlot[]) {
    elements.forEach(({ select, label }, i) => {
      const slot = slots[i];
      if (!slot) return;
      select.replaceChildren(new Option("Not featured", ""));
      if (slot.slug && !projects.has(slot.slug)) {
        select.append(new Option(`${index ? "Not published" : "Saved selection"}: ${slot.slug}`, slot.slug));
      }
      for (const group of groups) {
        if (!group.posts.length) continue;
        const options = document.createElement("optgroup");
        options.label = group.name;
        options.append(...group.posts.map(post => new Option(post.title, post.slug)));
        select.append(options);
      }
      select.value = slot.slug ?? "";
      select.disabled = !index || !projects.size;
      label.value = slot.label;
    });
    status.textContent = render();
  }

  elements.forEach(({ select, label, actions }, i) => {
    select.addEventListener("change", () => {
      status.textContent = render();
      changed();
    });
    label.addEventListener("input", changed);
    actions.forEach(action => action.addEventListener("click", () => {
      const slots = read();
      const selected = slots[i];
      if (!selected?.slug) return;
      const name = projects.get(selected.slug)?.title ?? selected.slug;
      const kind = action.dataset.placementAction;
      if (kind === "remove") {
        slots[i] = { slug: null, label: "" };
        load(slots);
        (select.disabled ? label : select).focus();
        status.textContent = [`Removed ${name} from placement ${i + 1}.`, status.textContent].filter(Boolean).join(" ");
      } else {
        const next = kind === "up" ? i - 1 : i + 1;
        const adjacent = slots[next];
        if (!adjacent) return;
        slots[next] = selected;
        slots[i] = adjacent;
        load(slots);
        const target = elements[next];
        const matching = target?.actions.find(item => item.dataset.placementAction === kind && !item.disabled);
        (matching ?? (target?.select.disabled ? target.label : target?.select))?.focus();
        status.textContent = [`Moved ${name} to placement ${next + 1}.`, target?.status.textContent, status.textContent].filter(Boolean).join(" ");
      }
      changed();
    }));
  });
  return { read, load };
}
