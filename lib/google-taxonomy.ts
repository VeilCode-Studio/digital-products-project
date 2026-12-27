import "server-only";
import { GOOGLE_TAXONOMY } from "./google-taxonomy-data";

// Google's own category list, for the category picker (/api/admin/google-categories) and for showing a saved
// category's name. The list is about 140 KB, so it stays on the server and the browser asks for matches.

export type GoogleCategory = { id: number; path: string };
type Entry = GoogleCategory & { name: string; search: string };
let cached: { list: Entry[]; byId: Map<number, Entry> } | null = null;

const fold = (text: string) => text.toLowerCase().replace(/&/g, " ").replace(/[^a-z0-9]+/g, " ").trim();

function taxonomy() {
  if (cached) return cached;
  const parents: string[] = [];
  const list = GOOGLE_TAXONOMY.trim().split("\n").map((line): Entry => {
    const [depth, id, name] = line.split("|");
    parents.length = Number(depth) - 1;
    parents.push(name);
    const path = parents.join(" > ");
    return { id: Number(id), path, name: fold(name), search: ` ${fold(path)}` };
  });
  cached = { list, byId: new Map(list.map((entry) => [entry.id, entry])) };
  return cached;
}

/** A category's full name, e.g. "Apparel & Accessories > Clothing > Dresses", or null for an unknown ID. */
export const googleCategoryPath = (id: number | null | undefined) => (id ? taxonomy().byId.get(id)?.path ?? null : null);

/** Categories whose name holds every word typed (or the start of it), closest first. */
export function searchGoogleCategories(query: string, limit = 25): GoogleCategory[] {
  // "tshirts" and "dress" should find "Shirts & Tops" and "Dresses": match word starts, without a plural s.
  const terms = fold(query).split(" ").filter(Boolean).slice(0, 6).map((term) => (term.length > 3 ? term.replace(/s$/, "") : term));
  if (!terms.length) return [];
  const rank = (entry: Entry) => {
    const own = terms.filter((term) => ` ${entry.name}`.includes(` ${term}`)).length;
    return (terms.length - own) * 1000 + (entry.name.startsWith(terms[0]) ? 0 : 100) + entry.name.length + entry.path.split(" > ").length * 5;
  };
  return taxonomy().list.filter((entry) => terms.every((term) => entry.search.includes(` ${term}`)))
    .map((entry) => ({ entry, score: rank(entry) })).sort((a, b) => a.score - b.score).slice(0, limit)
    .map(({ entry: { id, path } }) => ({ id, path }));
}
