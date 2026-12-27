import type { SiteProduct } from "./store-site";

// Picking a product's options inside the bag offer (components/catalog/bag-offer.tsx). Pure, so the
// rules shoppers meet are covered by tests/bag-offer.test.ts.

type Variant = SiteProduct["variants"][number];
export type OptionGroup = { name: string; values: string[] };
export type Picks = Record<string, string>;

/** Colour first, then size, then the rest, as product pages order them (lib/storefront.ts). */
const rank = (name: string) => (/^colou?r$/i.test(name) ? 0 : /^size$/i.test(name) ? 1 : 2);

/**
 * The choices a shopper has to make. An option every variant shares is no choice, so it's left out.
 * When the options can't tell the variants apart, the shopper picks by the variants' own names.
 */
export function optionGroups(variants: Variant[]): OptionGroup[] {
  if (variants.length < 2) return [];
  const names = [...new Set(variants.flatMap((v) => Object.keys(v.options ?? {})))];
  const groups = names
    .map((name) => ({ name, values: [...new Set(variants.map((v) => v.options?.[name] ?? ""))] }))
    .filter((group) => group.values.length > 1)
    .sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name));
  const keys = new Set(variants.map((v) => JSON.stringify(groups.map((g) => v.options?.[g.name] ?? ""))));
  const complete = groups.length > 0 && keys.size === variants.length && groups.every((g) => g.values.every(Boolean));
  return complete ? groups : [{ name: "Option", values: [...new Set(variants.map((v) => v.label))] }];
}

const valueOf = (variant: Variant, name: string) => variant.options?.[name] ?? variant.label;
const fits = (variant: Variant, groups: OptionGroup[], picks: Picks) =>
  groups.every((g) => !picks[g.name] || valueOf(variant, g.name) === picks[g.name]);

/** Whether a value can still be bought with what was picked in the groups before it. */
export function canPick(variants: Variant[], groups: OptionGroup[], picks: Picks, name: string, value: string) {
  const before = groups.slice(0, groups.findIndex((g) => g.name === name));
  return variants.some((v) => !v.soldOut && valueOf(v, name) === value && fits(v, before, picks));
}

/** Picks a value, and lets go of any later pick that can't be bought with it. */
export function pick(variants: Variant[], groups: OptionGroup[], picks: Picks, name: string, value: string) {
  const next: Picks = { ...picks, [name]: value };
  const dropped: { name: string; value: string }[] = [];
  for (const group of groups) {
    const chosen = next[group.name];
    if (group.name === name || !chosen || canPick(variants, groups, next, group.name, chosen)) continue;
    delete next[group.name];
    dropped.push({ name: group.name, value: chosen });
  }
  return { picks: next, dropped };
}

/** The variant that was fully chosen, or null while a choice is missing or it can't be bought. */
export function pickedVariant(variants: Variant[], groups: OptionGroup[], picks: Picks) {
  if (!groups.length) return variants.length === 1 && !variants[0].soldOut ? variants[0] : null;
  if (groups.some((g) => !picks[g.name])) return null;
  return variants.find((v) => !v.soldOut && fits(v, groups, picks)) ?? null;
}

/** The photo and price to show for what's picked so far. */
export function pickedLook(product: SiteProduct, groups: OptionGroup[], picks: Picks) {
  const open = product.variants.filter((v) => !v.soldOut);
  const matching = open.filter((v) => fits(v, groups, picks));
  const pool = matching.length ? matching : open.length ? open : product.variants;
  const prices = pool.length ? pool.map((v) => v.price) : product.price != null ? [product.price] : [];
  const anyPick = Object.keys(picks).length > 0;
  return {
    image: (anyPick ? matching.find((v) => v.image)?.image : null) ?? product.image,
    low: prices.length ? Math.min(...prices) : null,
    from: prices.length > 0 && Math.min(...prices) !== Math.max(...prices),
  };
}

/** Whether the bag can offer it at all: it has a price and something left to buy. */
export function canOffer(product: SiteProduct | undefined): product is SiteProduct {
  if (!product || product.price == null || product.soldOut) return false;
  return product.kind === "digital" || product.variants.some((v) => !v.soldOut);
}
