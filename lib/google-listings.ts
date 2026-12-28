import "server-only";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { listStorefronts } from "./storefronts";
import { activeVariants } from "./google-feed";
import { googleCategoryPath } from "./google-taxonomy";
import { googleListingOf, googleProblems, parseGoogleListing, GoogleListingError, type AgeGroup, type Gender, type GoogleListing, type GoogleProblem } from "./google-product";
import { parseShippingSettings, settingsFor } from "./shipping-countries";
import { getStore } from "./catalog";
import { supplierShips } from "./storefront";
import { suggestGoogle, supplierWords, type GoogleSuggestion } from "./google-suggest";
import type { StoreSite } from "./store-site";

// The Google Merchant Center app's product list: what each product still needs before Google can list it, and
// one change applied to many products. Only the workspace's own products are ever read or written.

export type ListingRow = {
  id: string; name: string; shopId: string | null; shop: string;
  /** Whether shoppers (and so Google) can see it; hidden and unlisted products aren't in the feed. */
  state: "live" | "draft" | "hidden";
  options: number;
  category: { id: number; path: string | null } | null; gender: Gender | null; ageGroup: AgeGroup | null;
  problems: GoogleProblem[];
  /** What PodStore can fill in from the product itself. Never saved until the merchant agrees. */
  suggested: GoogleSuggestion | null;
};
type Row = { id: string; name: string; tagline: string | null; status: string; storefront_id: string | null; page: unknown; currency: string; shipping_profile_id: string | null; us_shipping?: import("./shipping-countries").UsRule | null; revision: number };

const MAX_PRODUCTS = 2000, MAX_BULK = 500;

async function physicalProducts(storeId: string) {
  const rows: Row[] = [];
  for (let from = 0; from < MAX_PRODUCTS; from += 1000) {
    const { data, error } = await getSupabase().from("products").select("id,name,tagline,status,storefront_id,page,currency,shipping_profile_id,us_shipping,revision")
      .eq("store_id", storeId).eq("kind", "physical").is("deleted_at", null).order("name").order("id").range(from, from + 999);
    if (error) throw new HttpError(503, "Your products couldn't be loaded. Please try again.");
    rows.push(...((data ?? []) as Row[]));
    if ((data ?? []).length < 1000) break;
  }
  return rows;
}

/** The Printful catalogue name of each product made there. Printful being slow or down only means fewer suggestions. */
async function printfulNames(storeId: string): Promise<Map<string, string>> {
  try {
    const { data } = await getSupabase().from("printful_products").select("product_id,catalog_product_id").eq("store_id", storeId).limit(MAX_PRODUCTS);
    const made = (data ?? []) as { product_id: string; catalog_product_id: number }[];
    if (!made.length) return new Map();
    const names = await Promise.race([
      import("./printful").then(({ catalogNames }) => catalogNames(storeId, made.map((entry) => entry.catalog_product_id))),
      new Promise<Map<number, string>>((resolve) => setTimeout(() => resolve(new Map()), 4_000)),
    ]);
    return new Map(made.flatMap((entry) => { const name = names.get(entry.catalog_product_id); return name ? [[entry.product_id, name] as const] : []; }));
  } catch { return new Map(); }
}

/** Every physical product with what Google is missing, by shop then name. `suggest: false` leaves out PodStore's suggestions, which can wait on Printful. */
export async function googleListings(storeId: string, suggest = true): Promise<ListingRow[]> {
  const products = await physicalProducts(storeId);
  if (!products.length) return [];
  const profiles = [...new Set(products.map((p) => p.shipping_profile_id).filter((id): id is string => !!id))];
  const [variants, fronts, store, printful, rates] = await Promise.all([
    activeVariants(products.map((p) => p.id)).catch(() => { throw new HttpError(503, "Your products couldn't be loaded. Please try again."); }),
    listStorefronts(storeId),
    getStore(storeId),
    suggest ? printfulNames(storeId) : new Map<string, string>(),
    profiles.length ? getSupabase().from("shipping_rates").select("profile_id,currency").eq("store_id", storeId).in("profile_id", profiles).eq("market", "US").eq("active", true)
      : Promise.resolve({ data: [] as { profile_id: string; currency: string }[], error: null }),
  ]);
  if (rates.error) throw new HttpError(503, "Your shipping rates couldn't be loaded. Please try again.");
  const settings = parseShippingSettings(store?.shipping_settings);
  const sites = new Map(fronts.map((front) => [front.id, { live: front.site_published as StoreSite | null, name: ((front.site_published ?? front.site_draft) as { name?: string } | null)?.name ?? "Storefront" }]));
  const own = new Map<string, typeof variants>();
  for (const variant of variants) own.set(variant.product_id, [...(own.get(variant.product_id) ?? []), variant]);

  return products.map((product): ListingRow => {
    const listing = googleListingOf(product.page), options = own.get(product.id) ?? [];
    const page = product.page as { seo?: { hidden?: unknown }; sections?: { type?: string; data?: { media?: { kind?: string }[] } }[] } | null;
    const site = product.storefront_id ? sites.get(product.storefront_id) : undefined;
    const sold = product.status === "published" && (!product.storefront_id || !!site?.live?.productIds?.includes(product.id));
    const problems = options.length ? googleProblems(listing, options) : [];
    const photo = Array.isArray(page?.sections) && page.sections.some((s) => s?.type === "hero" && s.data?.media?.some((m) => m?.kind === "image"));
    const noPhoto = photo ? 0 : options.filter((v) => !v.image_path).length;
    if (noPhoto) problems.push({ field: "photo", text: noPhoto === options.length ? "Add a photo." : `Add a photo for ${noPhoto} of ${options.length} options.` });
    // The same rule as the feed: live US prices send the supplier's cost for that option, or nothing.
    const flat = (rates.data ?? []).some((rate) => rate.profile_id === product.shipping_profile_id && rate.currency === product.currency);
    const { usLive, usFree } = settingsFor(settings, product.us_shipping);
    const unshipped = usFree ? 0 : options.filter((v) => (usLive && supplierShips(v) ? v.supplier_shipping == null : !flat)).length;
    if (unshipped) problems.push({ field: "shipping", text: `No US shipping price${unshipped === options.length ? "" : ` for ${unshipped} of ${options.length} options`}. Google needs one here or in Merchant Center.` });
    if (product.currency !== "usd") problems.push({ field: "currency", text: `Priced in ${product.currency.toUpperCase()}. Listings in the United States need US dollars.` });
    return {
      id: product.id, name: product.name, shopId: product.storefront_id, shop: site?.name ?? "Single-product stores",
      state: !sold ? "draft" : page?.seo?.hidden === true ? "hidden" : "live", options: options.length,
      category: listing.category ? { id: listing.category, path: googleCategoryPath(listing.category) } : null,
      gender: listing.gender ?? null, ageGroup: listing.ageGroup ?? null, problems,
      suggested: suggest && options.length ? suggestGoogle({ name: product.name, tagline: product.tagline, supplier: [printful.get(product.id), ...new Set(options.map((v) => supplierWords(v.supplier_url)))].filter((words): words is string => !!words), variants: options }, listing) : null,
    };
  }).sort((a, b) => a.shop.localeCompare(b.shop) || a.name.localeCompare(b.name));
}

/** Refuses a category that isn't on Google's list, so a wrong number never reaches a feed. */
export function requireGoogleCategory(listing: GoogleListing | undefined) {
  if (listing?.category !== undefined && !googleCategoryPath(listing.category)) throw new HttpError(400, "Choose a Google category from the list.");
}

/** Sets a category, gender or age group on many products. Fields left out stay as they are on each product. */
export async function applyGoogleListing(storeId: string, input: Record<string, unknown>) {
  const ids = Array.isArray(input.ids) ? [...new Set(input.ids.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 100))] : [];
  if (!ids.length) throw new HttpError(400, "Choose at least one product.");
  if (ids.length > MAX_BULK) throw new HttpError(400, `Change up to ${MAX_BULK} products at a time.`);
  let change: GoogleListing | undefined;
  try {
    change = parseGoogleListing({ category: input.category, gender: input.gender, ageGroup: input.ageGroup });
  } catch (error) {
    throw new HttpError(400, error instanceof GoogleListingError ? error.message : "Check the details and try again.");
  }
  if (!change) throw new HttpError(400, "Choose a category, who it's for or an age group to apply.");
  requireGoogleCategory(change);

  return saveMany(storeId, ids, (_id, now) => ({ ...now, ...change }));
}

/** Saves what PodStore suggested for the products the merchant ticked, worked out again here. Only empty fields change. */
export async function applySuggested(storeId: string, input: Record<string, unknown>) {
  const ids = Array.isArray(input.ids) ? [...new Set(input.ids.filter((id): id is string => typeof id === "string" && id.length <= 100))] : [];
  if (!ids.length) throw new HttpError(400, "Choose at least one product.");
  if (ids.length > MAX_BULK) throw new HttpError(400, `Change up to ${MAX_BULK} products at a time.`);
  const found = new Map((await googleListings(storeId)).flatMap((row) => (row.suggested ? [[row.id, row.suggested.listing] as const] : [])));
  return saveMany(storeId, ids, (id, now) => { const add = found.get(id); return add ? { ...add, ...now } : null; });
}

/** One product's Google details, for a draft an assistant fills in. */
export async function saveGoogleListing(storeId: string, id: string, listing: GoogleListing) {
  requireGoogleCategory(listing);
  if (!(await saveMany(storeId, [id], (_id, now) => ({ ...now, ...listing }))).updated) throw new HttpError(409, "The product was changed at the same moment. Try again.");
}

async function saveMany(storeId: string, ids: string[], next: (id: string, now: GoogleListing) => GoogleListing | null) {
  const db = getSupabase();
  const apply = async (id: string): Promise<boolean> => {
    // A save from the editor in between changes the revision: read again and try once more, so neither is lost.
    for (let attempt = 0; attempt < 2; attempt++) {
      const { data, error } = await db.from("products").select("id,page,revision").eq("store_id", storeId).eq("id", id).eq("kind", "physical").is("deleted_at", null).maybeSingle();
      const row = data as Pick<Row, "id" | "page" | "revision"> | null;
      if (error || !row || !row.page || typeof row.page !== "object" || Array.isArray(row.page)) return false;
      const google = next(id, googleListingOf(row.page));
      if (!google) return false;
      const page = { ...(row.page as Record<string, unknown>), google };
      const saved = await db.from("products").update({ page, revision: row.revision + 1, updated_at: new Date().toISOString() } as never)
        .eq("store_id", storeId).eq("id", id).eq("revision", row.revision).select("id");
      if (!saved.error && (saved.data as unknown[] | null)?.length) return true;
    }
    return false;
  };
  let updated = 0;
  for (let start = 0; start < ids.length; start += 10) updated += (await Promise.all(ids.slice(start, start + 10).map(apply))).filter(Boolean).length;
  return { updated, failed: ids.length - updated };
}
