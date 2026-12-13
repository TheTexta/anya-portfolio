import type { ContactContent } from "./content";

const introduction = "I’m looking for a job or internship in media and film. Feel free to reach out by email";
export const defaultContact: ContactContent = {
  message: `${introduction} or connect with me on LinkedIn.`,
  email: "anyakasurii@gmail.com",
  linkedin: "https://www.linkedin.com/in/anya-kasuri-75182322a/",
};

// The editor preview and the public page use the same words and link boundaries.
export function contactParts(contact: ContactContent, hasResume: boolean) {
  let message = contact.message.trim();
  if (hasResume && message === defaultContact.message) {
    message = `${introduction}, connect with me on LinkedIn or have a look at my résumé.`;
  }
  const links = new Map([["email", `mailto:${contact.email}`], ["linkedin", contact.linkedin]]);
  if (hasResume) links.set("résumé", "/resume");
  const words = message.split(/(?<![\p{L}\p{N}_@])(email|LinkedIn|résumé)(?![\p{L}\p{N}_@])/iu);
  const parts = words.map((text, i) => ({ text, href: i % 2 ? links.get(text.toLowerCase()) : undefined }));
  if (hasResume && !parts.some(part => part.href === "/resume")) {
    parts.push({ text: " View my ", href: undefined }, { text: "résumé", href: "/resume" }, { text: ".", href: undefined });
  }
  return parts;
}
