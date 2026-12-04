// Which products a "You might also like" section shows. Pure, so product pages, previews and tests share it.
//
// Picked: the owner's chosen products in their order. Automatic: products that share a collection with
// this one first (in the storefront's collection order), then the rest of the catalog in catalog order.
// Callers pass only products a shopper may see (published, or anything in a shared draft preview).

export const RELATED_SOURCES = ["auto", "picked"] as const;
export type RelatedSource = (typeof RELATED_SOURCES)[number];
export const RELATED_MIN = 2;
export const RELATED_MAX = 8;

export type RelatedSettings = { source: RelatedSource; productIds: readonly string[]; count: number };

export function pickRelated<T extends { id: string }>(
  currentId: string,
  candidates: readonly T[],
  settings: RelatedSettings,
  collections: readonly { productIds: readonly string[] }[] = [],
): T[] {
  const byId = new Map(candidates.map((product) => [product.id, product]));
  // Picked lists show every pick; automatic ones show the chosen number.
  const count = settings.source === "picked" ? RELATED_MAX : Math.min(Math.max(Math.trunc(settings.count) || RELATED_MIN, 1), RELATED_MAX);
  let order: string[];
  if (settings.source === "picked") order = [...settings.productIds];
  else {
    const siblings = collections.filter((collection) => collection.productIds.includes(currentId)).flatMap((collection) => collection.productIds);
    order = [...siblings, ...candidates.map((product) => product.id)];
  }
  const seen = new Set<string>([currentId]);
  const picked: T[] = [];
  for (const id of order) {
    if (seen.has(id)) continue;
    seen.add(id);
    const product = byId.get(id);
    if (product) picked.push(product);
    if (picked.length === count) break;
  }
  return picked;
}
