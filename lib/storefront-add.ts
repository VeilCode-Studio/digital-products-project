import "server-only";
import { randomUUID } from "node:crypto";
import { getCatalogProduct, getStore } from "./catalog";
import { cjPidFromUrl } from "./cj";
import { withCjLookups } from "./cj-connections";
import { importCjPhotos } from "./cj-media";
import type { CjProductDetails, CjShippingQuote, CjVariant } from "./cj-options";
import { suggestedListing } from "./google-suggest";
import { HttpError } from "./http";
import { createStore, deleteStoreProduct, loadStoreEditor, saveStore } from "./manage-stores";
import { createStoreFromResearch, linkResearch, loadResearch } from "./research";
import type { ResearchProduct } from "./research.types";
import { effectiveRule } from "./storefront-details";
import { detailsComplete, makesPromise, parseStoreDetails } from "./store-details";
import { MAX_GALLERY, MAX_STOCK, MAX_VARIANTS, slugify, type VariantInput } from "./store-input";
import type { StorePage } from "./store-page";
import { listStorefronts } from "./storefronts";
import type { UsRule } from "./shipping-countries";
import { cjDetails, cjQuotes, recordSupplierCosts } from "./supplier-costs";
import { getSupabase } from "./supabase";
import type { ShippingRate } from "./catalog.types";

// "Add to storefront": a CJ product, or an idea from the research board, becomes one draft directly in the
// chosen storefront. It is never a single-product store on the way. Only what the supplier and the storefront
// say is filled in; nothing is published, ordered or spent.

export type AddTarget = {
  id: string; name: string; live: boolean;
  /** Who pays US delivery there, and the store's own rate when it charges one. */
  rule: UsRule; ownRate: number | null;
  /** Its seller, returns and processing details are filled in, so its products need nothing more. */
  complete: boolean;
  /** This CJ product is already in it. */
  existing: { id: string; name: string } | null;
};
export type AddChoices = {
  targets: AddTarget[];
  product: CjProductDetails | null;
  idea: Pick<ResearchProduct, "id" | "kind" | "title" | "target_price" | "supplier"> | null;
};
export type AddResult = {
  productId: string; storefrontId: string;
  photos: number;
  /** Chosen photos CJ didn't hand over. */
  photosMissed: number;
  /** Options whose cost or delivery price is still to come: ask record-costs to continue from `next`. */
  remaining: number; next: number;
  /** What stands between this draft and publishing, in plain words. */
  missing: string[];
};

const PHOTOS_MAX = 24;
const text = (value: unknown, max: number) => typeof value === "string" ? value.replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ").trim().slice(0, max).trim() : "";
const pidOf = (body: Record<string, unknown>) => {
  const given = typeof body.pid === "string" ? body.pid.trim() : "";
  return /^[A-Za-z0-9-]{1,64}$/.test(given) ? given : cjPidFromUrl(typeof body.url === "string" ? body.url.trim() : null);
};

async function targetsFor(storeId: string, pid: string | null): Promise<AddTarget[]> {
  const db = getSupabase();
  const rows = (await listStorefronts(storeId)).filter((row) => row.site_draft);
  if (!rows.length) return [];
  const details = new Map(rows.map((row) => [row.id, parseStoreDetails(row.selling_details)]));
  const profiles = [...details.values()].flatMap((entry) => entry.shippingProfileId ?? []);
  const [store, rates, links, products] = await Promise.all([
    getStore(storeId),
    profiles.length ? db.from("shipping_rates").select("*").eq("store_id", storeId).in("profile_id", profiles).eq("market", "US").eq("active", true).order("amount") : { data: [], error: null },
    pid ? db.from("product_variants").select("product_id,supplier_url").eq("store_id", storeId) : { data: [], error: null },
    pid ? db.from("products").select("id,name,storefront_id").eq("store_id", storeId).is("deleted_at", null) : { data: [], error: null },
  ]);
  if (rates.error || links.error || products.error) throw new HttpError(503, "Your storefronts couldn't be loaded. Please try again.");
  const same = new Set(((links.data ?? []) as { product_id: string; supplier_url: string | null }[]).filter((row) => pid && cjPidFromUrl(row.supplier_url) === pid).map((row) => row.product_id));
  return rows.map((row): AddTarget => {
    const own = details.get(row.id)!;
    const match = ((products.data ?? []) as { id: string; name: string; storefront_id: string | null }[]).find((product) => product.storefront_id === row.id && same.has(product.id));
    return {
      id: row.id, name: row.site_draft!.name, live: !!row.site_published,
      rule: effectiveRule(store?.shipping_settings, own.shipping),
      ownRate: ((rates.data ?? []) as ShippingRate[]).find((rate) => rate.profile_id === own.shippingProfileId)?.amount ?? null,
      complete: detailsComplete(own.policies), existing: match ? { id: match.id, name: match.name } : null,
    };
  });
}

/** Everything the "Add to storefront" window shows, before anything is created. */
export async function addChoices(storeId: string, body: Record<string, unknown>): Promise<AddChoices> {
  const idea = body.ideaId ? await loadResearch(body.ideaId, storeId) : null;
  const pid = pidOf(body) ?? cjPidFromUrl(idea?.supplier?.url ?? null) ?? (idea?.supplier?.source === "cj" ? idea.supplier.id : null);
  const [product, targets] = await Promise.all([
    pid && idea?.kind !== "digital" ? withCjLookups(storeId, () => cjDetails(pid)) : null,
    targetsFor(storeId, pid),
  ]);
  return { targets, product, idea: idea && { id: idea.id, kind: idea.kind, title: idea.title, target_price: idea.target_price, supplier: idea.supplier } };
}

async function target(storeId: string, id: unknown, pid: string | null) {
  const found = (await targetsFor(storeId, pid)).find((entry) => entry.id === id);
  if (!found) throw new HttpError(404, "Choose one of your storefronts.");
  return found;
}

/** An idea to link, checked before anything is made. */
async function freeIdea(storeId: string, id: unknown) {
  if (!id) return null;
  const idea = await loadResearch(id, storeId);
  if (idea.store_product_id && await getCatalogProduct(idea.store_product_id, storeId)) throw new HttpError(409, "This idea already has a product. Open it from the card.");
  return idea;
}

/** Tries the name's address, then -2, -3 and so on: the merchant never has to think of one. */
async function createDraft(storeId: string, storefrontId: string, name: string, supplied: boolean) {
  const base = slugify(name).slice(0, 72).replace(/-+$/, "") || "product";
  for (let n = 1; ; n += 1) {
    try { return await createStore({ name, slug: n === 1 ? base : `${base}-${n}`, storefrontId, ...(supplied ? { supplied: true } : {}) }, storeId); }
    catch (error) { if (!(error instanceof HttpError) || error.status !== 409 || n >= 20) throw error; }
  }
}

/** The photo's choice ("Color: Khaki"), when every option showing it shares one and it isn't the only one. */
function choiceOf(image: string, picked: CjVariant[], names: string[]) {
  const using = picked.filter((variant) => variant.image === image);
  if (!using.length) return null;
  for (const name of names) {
    const values = new Set(using.map((variant) => variant.options[name]));
    if (values.size === 1 && new Set(picked.map((variant) => variant.options[name])).size > 1) return { name, value: [...values][0] };
  }
  return null;
}

/** The supplier's wording as page sections, without any promise about delivery or returns the store doesn't make. */
function describe(page: StorePage, name: string, description: string, media: { path: string; choice: { name: string; value: string } | null }[], materials: string[], optionNames: string[]) {
  const lines = description.split("\n").map((line) => line.trim()).filter((line) => line && !makesPromise(line) && !/^product (information|images?|description)\s*:?$/i.test(line));
  // "Sleeve length: short sleeve" belongs in the details table. The options have their own buttons, and the
  // supplier's list of them would name ones this store doesn't sell.
  const choices = new Set(optionNames.map((option) => option.toLowerCase())), rows = materials.length ? [{ label: "Material", value: materials.join(", ").slice(0, 300) }] : [];
  const words = lines.filter((line) => {
    const [, label, value] = /^([^:.]{2,60}):\s*(\S.{0,299})$/.exec(line) ?? [];
    if (!label || /^(note|notes|packing list|package includes?)$/i.test(label) || rows.length >= 25) return true;
    if (!choices.has(label.trim().toLowerCase()) && !rows.some((row) => row.label.toLowerCase() === label.trim().toLowerCase())) rows.push({ label: label.trim(), value });
    return false;
  }).join("\n");
  return {
    ...page,
    sections: page.sections.map((section) => {
      if (section.type === "hero") return { ...section, data: { ...section.data, headline: name,
        media: media.map(({ path, choice }) => ({ path, kind: "image" as const, alt: `${name}${choice ? `, ${choice.value}` : ""}`.slice(0, 160), poster: null, ...(choice ? { forOption: choice } : {}) })) } };
      if (section.type === "features" && words) return { ...section, data: { items: (words.match(/[\s\S]{1,600}(?:(?<=[.!?\n])\s|$)|[\s\S]{1,600}(?:\s|$)|[\s\S]{1,600}/g) ?? []).slice(0, 8)
        .map((part, index) => ({ eyebrow: "", title: index === 0 ? "Product details" : "More details", text: part.trim(), media: null })).filter((item) => item.text) } };
      if (section.type === "specs" && rows.length) return { ...section, enabled: true, data: { ...section.data, rows } };
      return section;
    }),
  } as StorePage;
}

type Choice = { variant: CjVariant; price: number };
function picksFrom(raw: unknown, product: CjProductDetails): Choice[] {
  const list = Array.isArray(raw) ? raw : [];
  if (!list.length) throw new HttpError(400, "Choose at least one option to sell.");
  if (list.length > MAX_VARIANTS) throw new HttpError(400, `Choose up to ${MAX_VARIANTS} options.`);
  const seen = new Set<string>();
  return list.map((entry) => {
    const { vid, price } = (entry ?? {}) as { vid?: unknown; price?: unknown };
    const variant = product.variants.find((option) => option.vid === vid);
    if (!variant || seen.has(variant.vid)) throw new HttpError(400, "One of these options is no longer on CJ. Reload and choose again.");
    seen.add(variant.vid);
    if (variant.stock === 0) throw new HttpError(409, `CJ is sold out of ${variant.label || "this product"}. Choose another option.`);
    if (!Number.isInteger(price) || (price as number) < 50 || (price as number) > 10_000_000) throw new HttpError(400, `Set a price of at least $0.50${variant.label ? ` for ${variant.label}` : ""}.`);
    return { variant, price: price as number };
  });
}

/** How this product ships: the store's rule for what's charged, CJ's own quote for the time it takes. */
function deliveryProfile(name: string, place: AddTarget, quotes: CjShippingQuote[]) {
  const timed = quotes.filter((quote) => quote.minDays !== null);
  if (!quotes.length || !timed.length) return null;
  const amount = place.rule === "free" ? 0 : place.rule === "rates" && place.ownRate !== null ? place.ownRate : Math.max(...quotes.map((quote) => quote.amount));
  return {
    id: randomUUID(), name: `${name.slice(0, 68).trim()} delivery`,
    rates: [{
      id: randomUUID(), market: "US", name: amount === 0 ? "Free delivery" : "Standard delivery", amount, currency: "usd",
      min_days: Math.min(...timed.map((quote) => quote.minDays!)), max_days: Math.max(...timed.map((quote) => quote.maxDays ?? quote.minDays!)), active: true,
    }],
  };
}

export const addCjProduct = (storeId: string, body: Record<string, unknown>) => withCjLookups(storeId, () => add(storeId, body));

async function add(storeId: string, body: Record<string, unknown>): Promise<AddResult> {
  const pid = pidOf(body);
  if (!pid) throw new HttpError(400, "Choose a CJ product first.");
  const [product, place, idea] = await Promise.all([cjDetails(pid), target(storeId, body.storefrontId, pid), freeIdea(storeId, body.ideaId)]);
  if (place.existing && body.again !== true) throw new HttpError(409, `${place.name} already has this product, as “${place.existing.name}”.`, { existing: place.existing });
  const picks = picksFrom(body.picks, product);
  const name = text(body.name, 120) || product.name.slice(0, 120).trim();
  const description = typeof body.description === "string" ? text(body.description, 5000) : product.description ?? "";

  // Priced before anything is created, for up to four differently packed options.
  const parcels = [...new Map(picks.map(({ variant }) => [variant.parcel, variant])).values()].slice(0, 4);
  const { quotes } = await cjQuotes(storeId, pid, "US", parcels.map((variant) => variant.vid));
  const profile = deliveryProfile(name, place, Object.values(quotes).filter((quote) => quote !== null));

  const { id } = await createDraft(storeId, place.id, name, true);
  try {
    // The merchant's chosen photos first, then the photo of each option they sell.
    const gallery = Array.isArray(body.images) ? body.images.filter((url): url is string => typeof url === "string") : (product.images ?? []).slice(0, 8);
    const wanted = [...new Set([...gallery, ...picks.flatMap(({ variant }) => variant.image ?? [])])].slice(0, PHOTOS_MAX);
    const photos = wanted.length ? await importCjPhotos({ productId: id, supplierUrl: product.url, images: wanted }, PHOTOS_MAX, 22_000, storeId).catch(() => null) : null;
    const sources = photos?.sources ?? {};

    const editor = await loadStoreEditor(id, storeId);
    const variants: VariantInput[] = picks.map(({ variant, price }) => ({
      id: randomUUID(), options: variant.options, sku: null, price_amount: price, compare_at_amount: null,
      image_path: variant.image ? sources[variant.image] ?? null : null, active: true, supplier_url: product.url, supplier_sku: variant.sku ?? variant.vid,
      stock: variant.stock === null ? null : Math.min(variant.stock, MAX_STOCK), stock_seen: null,
    }));
    const chosen = picks.map((pick) => pick.variant);
    // The gallery holds so many; an option's own photo still shows when it's chosen.
    const media = wanted.filter((url) => sources[url]).slice(0, MAX_GALLERY).map((url) => ({ path: sources[url], choice: choiceOf(url, chosen, product.optionNames) }));
    const page = describe(editor.product.page, name, description, media, product.materials, product.optionNames);
    // What CJ says about who it's for goes to Google with it; the merchant can change it in the editor.
    const google = suggestedListing({ name, tagline: "", supplier: [product.name, product.category ?? ""], variants }, page);
    await saveStore({
      ...editor.product, status: "draft", page: google ? { ...page, google } : page, variants,
      profiles: profile ? [profile] : [], shippingProfileId: profile?.id ?? null,
      // Follows the storefront in everything.
      ownDetails: [],
    }, storeId);
    const costs = await recordSupplierCosts(storeId, id, "missing", [], 8_000).catch(() => ({ remaining: variants.length, next: 0 }));
    if (idea) await linkResearch(storeId, idea, id);
    return {
      productId: id, storefrontId: place.id, photos: media.length, photosMissed: wanted.length - Object.keys(sources).length,
      remaining: costs.remaining, next: "next" in costs ? costs.next ?? 0 : 0,
      missing: [
        ...(place.complete ? [] : ["The storefront's store details: who sells, returns and processing time."]),
        ...(profile ? [] : ["A delivery time: CJ didn't give one for the US."]),
        ...(media.length ? [] : ["Photos: CJ's couldn't be copied."]),
      ],
    };
  } catch (error) {
    // Nothing half-made stays behind.
    const left = await getCatalogProduct(id, storeId).catch(() => null);
    if (left) await deleteStoreProduct({ id, revision: left.revision, confirm_name: left.name }, storeId).catch(() => {});
    throw error;
  }
}

/** An idea without a CJ product: a draft in the storefront with its name, price and supplier, to finish by hand. */
export async function addIdea(storeId: string, body: Record<string, unknown>): Promise<{ productId: string; storefrontId: string }> {
  const place = await target(storeId, body.storefrontId, null);
  const idea = await freeIdea(storeId, body.ideaId);
  if (!idea) throw new HttpError(400, "Choose an idea first.");
  const slug = slugify(idea.title).slice(0, 72).replace(/-+$/, "") || "product";
  if (idea.kind === "digital") {
    const { createDigitalFromResearch } = await import("./research-digital");
    const { productId } = await createDigitalFromResearch({ id: idea.id, slug: `${slug}-${idea.id.slice(0, 4)}`, storefrontId: place.id }, storeId);
    return { productId, storefrontId: place.id };
  }
  let productId = "";
  for (let n = 1; !productId; n += 1) {
    try { ({ productId } = await createStoreFromResearch({ id: idea.id, slug: n === 1 ? slug : `${slug}-${n}`, storefrontId: place.id }, storeId)); }
    catch (error) { if (!(error instanceof HttpError) || error.status !== 409 || n >= 20) throw error; }
  }
  if (idea.target_price !== null && idea.target_price >= 50) {
    const editor = await loadStoreEditor(productId, storeId), variantId = randomUUID();
    await saveStore({
      ...editor.product, status: "draft", profiles: [], ownDetails: [],
      variants: [{ id: variantId, options: {}, sku: null, price_amount: idea.target_price, compare_at_amount: null, image_path: null, active: true, supplier_url: idea.supplier?.url ?? null, supplier_sku: null, stock: null, stock_seen: null }],
    }, storeId);
    const now = new Date().toISOString();
    if (idea.supplier) await getSupabase().from("product_variants")
      .update({ unit_cost: idea.supplier.cost, supplier_shipping: idea.supplier.shipping, cost_source: "manual", cost_updated_at: now, supplier_checked_at: now }).eq("id", variantId).eq("store_id", storeId);
  }
  return { productId, storefrontId: place.id };
}

/** A draft single-product store becomes a product of a storefront. Its content stays and nothing is copied. */
export async function moveToStorefront(storeId: string, body: Record<string, unknown>) {
  const place = await target(storeId, body.storefrontId, null);
  const product = typeof body.productId === "string" ? await getCatalogProduct(body.productId, storeId) : null;
  if (!product) throw new HttpError(404, "That product no longer exists.");
  if (product.storefront_id === place.id) return { productId: product.id, storefrontId: place.id };
  if (product.storefront_id) throw new HttpError(409, "This product already belongs to another storefront.");
  if (product.status !== "draft") throw new HttpError(409, "This store is live, so its address can't change. Unpublish it first, then move it.");
  const { error } = await getSupabase().rpc("move_store_to_storefront", { p_store_id: storeId, p_product_id: product.id, p_storefront_id: place.id });
  if (error) throw error.code === "PT409" ? new HttpError(409, "This store changed while it was moving. Reload and try again.")
    : error.code === "PT404" ? new HttpError(404, "Choose one of your storefronts.") : new HttpError(503, "The store couldn't be moved. Please try again.");
  return { productId: product.id, storefrontId: place.id };
}
