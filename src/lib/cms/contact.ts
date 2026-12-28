import type { ContactContent } from "./content";

const introduction = "I’m looking for a job or internship in media and film. Feel free to reach out by email";
export const defaultContact: ContactContent = {
  message: `${introduction} or connect with me on LinkedIn.`,
  email: "anyakasurii@gmail.com",
  linkedin: "https://www.linkedin.com/in/anya-kasuri-75182322a/",
};

function contactWords(message: string, hasResume: boolean) {
  const copy = message.trim();
  const paragraph = hasResume && copy === defaultContact.message
    ? `${introduction}, connect with me on LinkedIn or have a look at my résumé.`
    : copy;
  // Match the database's explicit separators independently of its locale.
  return paragraph
    .split(/([\s!"#$%&'()*+,./:;<=>?[\\\]^`{|}~«»‘’“”‐‑‒–—―…·，。！？、：；（）-]+)/u)
    .map(text => ({ text, word: text.normalize("NFC").toLowerCase() }));
}

export const contactLinkErrors = {
  email: "Add “email” where the email link should appear.",
  linkedin: "Add “LinkedIn” where the LinkedIn link should appear.",
  résumé: "Add “résumé” where the PDF link should appear.",
};

export function missingContactLinks(message: string, hasResume: boolean) {
  const words = new Set(contactWords(message, hasResume).map(part => part.word));
  const required = ["email", "linkedin", "résumé"] as const;
  return required.filter(word => (word !== "résumé" || hasResume) && !words.has(word));
}

export function contactParts(contact: ContactContent, hasResume: boolean) {
  const links = new Map([["email", `mailto:${contact.email}`], ["linkedin", contact.linkedin]]);
  if (hasResume) links.set("résumé", "/resume");
  return contactWords(contact.message, hasResume).map(({ text, word }) => ({ text, href: links.get(word) }));
}
