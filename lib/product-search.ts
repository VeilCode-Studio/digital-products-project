import type { SiteCollection, SiteProduct } from "./store-site";

// Finding products on a storefront. The shop page and every search style (StoreSite.search) use this,
// so a pop-up and the page it links to always agree on what matches.

const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const wordsOf = (query: string) => plain(query).split(/\s+/).filter(Boolean);

/** Collections whose name holds every word of the search. */
export function searchCollections(collections: SiteCollection[], query: string): SiteCollection[] {
  const words = wordsOf(query);
  return words.length ? collections.filter((c) => words.every((word) => plain(c.name).includes(word))) : [];
}

/**
 * Products with every word of the search in their name, short description, options or collections, in any
 * order. The best matches come first: names that start with the search, then names that hold its words.
 */
export function searchProducts<T extends SiteProduct>(products: T[], query: string, collections: SiteCollection[] = []): T[] {
  const words = wordsOf(query);
  if (!words.length) return products;
  const phrase = words.join(" ");
  return products
    .flatMap((product) => {
      const name = plain(product.name);
      const all = plain(
        [
          product.name,
          product.tagline,
          ...product.variants.map((v) => v.label),
          ...collections.filter((c) => c.productIds.includes(product.id)).map((c) => c.name),
        ].join(" "),
      );
      if (!words.every((word) => all.includes(word))) return [];
      return [{ product, rank: name.startsWith(phrase) ? 0 : name.includes(phrase) ? 1 : words.every((word) => name.includes(word)) ? 2 : 3 }];
    })
    .toSorted((a, b) => a.rank - b.rank)
    .map(({ product }) => product);
}

/** The search a shop address asks for (?q=), as text that is safe to put in the search box. */
export const shopQuery = (q: string | string[] | undefined) => (typeof q === "string" ? q.slice(0, 80) : "");
