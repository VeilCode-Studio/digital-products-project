import { CURRENCIES, type Currency } from "./store-config";
import { parseSeo, type SeoSettings } from "./seo-settings";

export type ProductInput = {
  id: string; revision: number; name: string; slug: string; tagline: string;
  description: string; includes: string[]; price_amount: number; currency: Currency;
  templates_url: string; status: "draft" | "published"; sort_order: number;
  /** Undefined when the form doesn't carry the field (assistant drafts), which keeps the saved list. */
  related_ids?: string[];
  /** Search & SEO settings: undefined keeps the saved ones, null clears them. */
  seo?: SeoSettings | null;
};

export const MAX_RELATED = 4;
const PRODUCT_ID = /^(lead-to-kickoff|[0-9a-f-]{36})$/;
export function parseProductInput(form: FormData): ProductInput {
  const read = (key: string, max: number) => {
    const value = form.get(key);
    if (typeof value !== "string" || value.length > max) throw new Error(`Invalid ${key.replace(/_/g, " ")}.`);
    return value.trim();
  };
  const id = read("id", 100);
  const revision = Number(read("revision", 10));
  const name = read("name", 120);
  const slug = read("slug", 100);
  const price = read("price", 12);
  const currency = read("currency", 3);
  const status = read("status", 10);
  const sort_order = Number(read("sort_order", 7));
  if (!PRODUCT_ID.test(id) || !Number.isInteger(revision) || revision < 0) throw new Error("Invalid product identifier or revision.");
  if (!name || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) throw new Error("Add a name and a lowercase URL slug (letters, numbers, and hyphens).");
  if (!/^\d+(\.\d{1,2})?$/.test(price)) throw new Error("Enter a price with up to two decimal places.");
  const price_amount = Math.round(Number(price) * 100);
  if (price_amount < 50 || price_amount > 99999999) throw new Error("Price must be between 0.50 and 999,999.99.");
  if (!CURRENCIES.includes(currency as Currency)) throw new Error("Choose a supported currency.");
  if (status !== "draft" && status !== "published") throw new Error("Choose draft or published.");
  if (!Number.isInteger(sort_order) || Math.abs(sort_order) > 999999) throw new Error("Display order must be a whole number.");
  const includes = read("includes", 2500).split("\n").map((line) => line.trim()).filter(Boolean);
  if (includes.length > 12 || includes.some((line) => line.length > 200)) throw new Error("Use up to 12 included items, 200 characters each.");
  return {
    id, revision, name, slug, price_amount, currency: currency as Currency, status, sort_order,
    tagline: read("tagline", 200), description: read("description", 10000), includes,
    templates_url: read("templates_url", 2000),
    related_ids: form.has("related") ? parseRelated(read("related", 1000), id) : undefined,
    seo: form.has("seo") ? parseDigitalSeo(read("seo", 2000)) : undefined,
  };
}

/** "id,id" in display order. Duplicates and the product itself are dropped. */
function parseRelated(value: string, self: string) {
  const ids = [...new Set(value.split(",").map((entry) => entry.trim()).filter((entry) => entry && entry !== self))];
  if (ids.length > MAX_RELATED) throw new Error(`Choose up to ${MAX_RELATED} related products.`);
  if (!ids.every((entry) => PRODUCT_ID.test(entry))) throw new Error("Invalid related product.");
  return ids;
}

/** A digital product's search settings, sent as JSON. Shared links use its cover, so there's no photo. */
function parseDigitalSeo(value: string): SeoSettings | null {
  if (!value) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(value);
  } catch {
    throw new Error("Invalid search settings.");
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid search settings.");
  return parseSeo({ ...(raw as Record<string, unknown>), image: undefined }, () => "") ?? null;
}
