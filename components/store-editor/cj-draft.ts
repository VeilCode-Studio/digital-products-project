// Turns chosen CJ options into the editor's options and variants. Pure, and nothing is saved until the
// owner saves: existing variants keep their id, price, photo and stock when their choices match.
import { optionsFromVariants, relinkPage, blankVariant, rematched, type Draft, type VariantDraft } from "./draft";
import { findCjVariant, sameChoices, type CjProductDetails, type CjVariant } from "@/lib/cj-options";
import { MAX_VARIANTS } from "@/lib/store-input";

const lower = (text: string) => text.trim().toLowerCase();

/** Which existing variant each chosen CJ option is: by the CJ option it's matched to, else by the same choices. */
function pairUp(variants: VariantDraft[], picked: CjVariant[], all: CjVariant[]) {
  const pairs = new Map<string, VariantDraft>(), used = new Set<string>();
  const claim = (cj: CjVariant, variant: VariantDraft | undefined) => { if (variant) { pairs.set(cj.vid, variant); used.add(variant.id); } };
  for (const cj of picked) claim(cj, variants.find((v) => !used.has(v.id) && sameChoices(all, v.options)?.vid === cj.vid));
  // A SKU shared by several variants says nothing about which is which.
  const skus = variants.map((v) => lower(v.supplierSku));
  for (const cj of picked) if (!pairs.has(cj.vid))
    claim(cj, variants.find((v) => !used.has(v.id) && lower(v.supplierSku) && skus.filter((s) => s === lower(v.supplierSku)).length === 1 && findCjVariant(all, v.supplierSku)?.vid === cj.vid));
  // A product that had no choices becomes the first option, so its address and history carry on.
  if (!pairs.size && picked[0] && variants.length === 1 && !Object.keys(variants[0].options).length) claim(picked[0], variants[0]);
  return pairs;
}

/**
 * Everything CJ has in stock that fits the option limit. When it doesn't fit, whole colours are left out
 * from the end, after the ones the product already sells.
 */
export function defaultCjOptions(product: CjProductDetails, draft: Draft, wanted: (variant: CjVariant) => boolean = () => true) {
  const inStock = product.variants.filter((variant) => variant.stock !== 0 && wanted(variant)), first = product.optionNames[0];
  if (inStock.length <= MAX_VARIANTS || !first) return { picked: inStock, leftOut: [] as string[] };
  const own = new Set(draft.variants.map((variant) => sameChoices(product.variants, variant.options)?.options[first]));
  const values = [...new Set(inStock.map((variant) => variant.options[first]))].sort((a, b) => Number(own.has(b)) - Number(own.has(a)));
  const leftOut: string[] = [];
  let picked = inStock;
  while (picked.length > MAX_VARIANTS && values.length > 1) {
    const drop = values.pop()!;
    leftOut.unshift(drop); picked = picked.filter((variant) => variant.options[first] !== drop);
  }
  return { picked, leftOut };
}

/** What applying these options would do, for the owner to see first. */
export function cjChanges(draft: Draft, picked: CjVariant[], all: CjVariant[]) {
  const kept = pairUp(draft.variants, picked, all), ids = new Set([...kept.values()].map((v) => v.id));
  return { added: picked.length - kept.size, kept: kept.size, removed: draft.variants.filter((v) => !ids.has(v.id)) };
}

/** `photos`: a saved media path for each CJ photo address that was copied. */
export function applyCjOptions(draft: Draft, picked: CjVariant[], all: CjVariant[], url: string, photos: Record<string, string> = {}): Draft {
  if (!picked.length) return draft;
  const pairs = pairUp(draft.variants, picked, all);
  const template = draft.variants[0] ?? blankVariant();
  // The merchant's own spelling of an option name ("Colour") stays.
  const rename = (name: string) => {
    const alike = (a: string) => lower(a).replace("colour", "color");
    return draft.options.find((option) => alike(option.name) === alike(name))?.name || name;
  };
  const variants = picked.map((cj): VariantDraft => {
    const own = pairs.get(cj.vid);
    return {
      ...rematched(own ?? { ...blankVariant(), price: template.price, compareAt: template.compareAt, image: template.image }, cj.sku ?? cj.vid),
      options: Object.fromEntries(Object.entries(cj.options).map(([name, value]) => [rename(name), value])),
      supplierUrl: url,
      ...(cj.image && photos[cj.image] ? { image: photos[cj.image] } : {}),
    };
  });
  const options = optionsFromVariants(variants);
  return {
    ...draft, variants, options,
    // Gallery photos linked to a choice that's gone show for every choice again.
    page: relinkPage(draft.page, (link) => {
      const option = options.find((entry) => lower(entry.name) === lower(link.name)), value = option?.values.find((entry) => lower(entry) === lower(link.value));
      return option && value ? { name: option.name, value } : null;
    }),
  };
}
