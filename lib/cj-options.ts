// CJ product details shared by the server (lib/cj.ts) and the product editor, and the pure rules that turn
// CJ's option text ("Khaki-2XL") into a store's options. Safe to import from the browser.

import type { PaidBy } from "./unit-margin";

export type CjVariant = {
  vid: string; sku: string | null;
  /** CJ's own name for this option, like "Khaki-2XL". Empty when the product has only one version. */
  label: string;
  options: Record<string, string>;
  image: string | null;
  /** US cents. */
  cost: number;
  /** Grams, and millimetres. Null when CJ doesn't say. */
  weight: number | null; size: [number, number, number] | null;
  /** Null when CJ didn't say: never shown as sold out. */
  stock: number | null; usStock: number | null;
  /** Options with the same key weigh and measure the same and ship from the same places, so one quote covers them. */
  parcel: string;
};
export type CjProductDetails = {
  pid: string; name: string; url: string; image: string | null; category: string | null;
  materials: string[]; packaging: string[]; hsCode: string | null; optionNames: string[]; variants: CjVariant[];
  /** CJ's gallery, and its own description as plain text. */
  images?: string[]; description?: string;
};
export type CjShippingQuote = { amount: number; name: string; minDays: number | null; maxDays: number | null; from: "US" | "CN" };
export type CjShippingQuotes = { quotes: Record<string, CjShippingQuote | null>; paidBy: PaidBy;
  /** US orders worth this much or more (cents) ship free, when the product has a free-shipping goal. */
  freeFrom: number | null;
};

const NAME_MAX = 30, VALUE_MAX = 40, OPTIONS_MAX = 3;
const tidy = (text: string, max: number) => text.replace(/\s+/g, " ").trim().slice(0, max).trim();

/**
 * Splits each option's text by the product's option names: "Color-Size" and "Khaki-2XL" make Color: Khaki,
 * Size: 2XL. When any of them can't be split with certainty ("T-shirt-S-M"), all keep CJ's text as one
 * option rather than guessing.
 */
export function splitCjOptions(names: string[], labels: string[]): Record<string, string>[] {
  const texts = labels.map((label) => tidy(label, 200));
  if (labels.length < 2) return labels.map(() => ({}));
  const clean = names.map((name) => tidy(name, NAME_MAX)).filter(Boolean);
  const unique = (rows: Record<string, string>[]) => new Set(rows.map((row) => Object.values(row).join("\n").toLowerCase())).size === rows.length;
  if (clean.length > 1 && clean.length <= OPTIONS_MAX && new Set(clean.map((name) => name.toLowerCase())).size === clean.length) {
    const parts = texts.map((text) => text.split("-").map((part) => tidy(part, VALUE_MAX)));
    if (parts.every((list) => list.length === clean.length && list.every(Boolean))) {
      const rows = parts.map((list) => Object.fromEntries(clean.map((name, i) => [name, list[i]])));
      if (unique(rows)) return rows;
    }
  }
  const name = clean.length === 1 ? clean[0] : "Option";
  const seen = new Set<string>();
  return texts.map((text, i) => {
    let value = tidy(text, VALUE_MAX) || `Option ${i + 1}`;
    for (let n = 2; seen.has(value.toLowerCase()); n += 1) value = `${tidy(text, VALUE_MAX - 5)} (${n})`;
    seen.add(value.toLowerCase());
    return { [name]: value };
  });
}

const norm = (text: string) => text.trim().toLowerCase().replace(/\s+/g, " ").replace(/grey/g, "gray");
const valueKey = (options: Record<string, string>) => Object.values(options).map(norm).sort().join("\n");

/** The CJ option a supplier SKU names: by CJ's SKU or variant id, or the only one there is. */
export function findCjVariant<T extends { vid: string; sku: string | null }>(variants: T[], supplierSku: string | null | undefined): T | null {
  const sku = supplierSku?.trim().toLowerCase();
  const match = sku ? variants.find((v) => v.vid.toLowerCase() === sku || v.sku?.toLowerCase() === sku) : undefined;
  return match ?? (variants.length === 1 ? variants[0] : null);
}

/** The CJ option with exactly the same choices ("Black / M"), whatever the options are called or their order. */
export function sameChoices(variants: CjVariant[], options: Record<string, string>): CjVariant | null {
  const key = valueKey(options);
  if (!key) return null;
  const found = variants.filter((v) => valueKey(v.options) === key);
  return found.length === 1 ? found[0] : null;
}
