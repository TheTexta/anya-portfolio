import { DEFAULT_CATEGORIES } from "../publishing/categories";
import { UUID, type PortfolioLink } from "./content";
import { defaultDocument } from "./default-content";

export type WorkIndex = {
  categories: { id: string; name: string; posts: { slug: string; title: string }[] }[];
};

type BiographyDestination =
  | { kind: "automatic"; categoryId: string }
  | { kind: "project"; slug: string; path: string }
  | { kind: "custom"; href: string };

const [film, social, tvm] = DEFAULT_CATEGORIES;
const legacyCategories = new Map([["tvm", tvm.id], ["post-credits", film.id], ["mws", social.id]]);
const categoryAddress = "https://anya-portfolio-liard.vercel.app/?biography-category=";
const directoryFragment = "#all-projects";

export function automaticBiographyUrl(categoryId: string) {
  return `${categoryAddress}${categoryId}${directoryFragment}`;
}

export function biographyDestination(link: Pick<PortfolioLink, "id" | "href">, origin: string): BiographyDestination {
  const legacyCategory = legacyCategories.get(link.id);
  if (legacyCategory && defaultDocument.links.some(original => original.id === link.id && original.href === link.href)) {
    return { kind: "automatic", categoryId: legacyCategory };
  }
  if (link.href.startsWith(categoryAddress) && link.href.endsWith(directoryFragment)) {
    const categoryId = link.href.slice(categoryAddress.length, -directoryFragment.length);
    if (UUID.test(categoryId)) return { kind: "automatic", categoryId };
  }
  if (URL.canParse(link.href)) {
    const url = new URL(link.href);
    const slug = url.pathname.match(/^\/work\/([^/]+)\/?$/)?.[1];
    if (url.origin === origin && slug) {
      return { kind: "project", slug, path: `${url.pathname}${url.search}${url.hash}` };
    }
  }
  return { kind: "custom", href: link.href };
}

export function biographyHref(link: Pick<PortfolioLink, "id" | "href">, index: WorkIndex | null, origin: string) {
  const destination = biographyDestination(link, origin);
  switch (destination.kind) {
    case "automatic": {
      const latest = index?.categories.find(group => group.id === destination.categoryId)?.posts[0];
      return latest && `/work/${latest.slug}`;
    }
    case "project":
      return index?.categories.some(group => group.posts.some(post => post.slug === destination.slug))
        ? destination.path : undefined;
    case "custom":
      return destination.href;
  }
}
