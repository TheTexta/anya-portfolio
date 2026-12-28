import { contactParts } from "../lib/cms/contact";
import type { ContactContent } from "../lib/cms/content";

export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.querySelector<T>(`#${id}`);
  if (!element) throw new Error(`Missing Homepage control: ${id}`);
  return element;
}

export function renderContactCopy(container: HTMLElement, contact: ContactContent, hasResume: boolean) {
  container.replaceChildren(...contactParts(contact, hasResume).map(part => {
    if (!part.href) return document.createTextNode(part.text);
    const word = document.createElement("span");
    word.className = "underline decoration-dotted underline-offset-4";
    word.textContent = part.text;
    return word;
  }));
}
