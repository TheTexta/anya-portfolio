import type { PortfolioDocument } from "../lib/cms/content";
import { showPrivatePreview } from "./private-preview";

const loads = new WeakMap<HTMLElement, AbortController>();

export async function showHomePreview(container: HTMLElement, document: PortfolioDocument): Promise<void> {
  loads.get(container)?.abort();
  const controller = new AbortController();
  loads.set(container, controller);
  try {
    await showPrivatePreview(container, "homepage", document, controller.signal);
  } catch (error) {
    if (!controller.signal.aborted) throw error;
  } finally {
    if (loads.get(container) === controller) loads.delete(container);
  }
}

export function closeHomePreview(container: HTMLElement) {
  loads.get(container)?.abort();
  container.replaceChildren();
}
