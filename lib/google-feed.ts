import "server-only";
import { storeOnline } from "./store-availability";
import { getSupabase } from "./supabase";
import { publicProductUrl } from "./domains";
import { publicSiteUrl } from "./site-domains";
import { publishedSite } from "./storefronts";
import { shopperApps } from "./workspace-apps";
import { parseStorePage } from "./store-page";
import { parseBrand } from "./store-themes";
import { soldOut } from "./stock";
import { supplierShips, variantLabel } from "./storefront";
import { productPhotoUrl } from "./product-photos";
import { getStore } from "./catalog";
import { parseShippingSettings, settingsFor } from "./shipping-countries";
import { googleListingOf, googleVariant } from "./google-product";
import type { ProductVariant, ShippingRate } from "./catalog.types";

// Google Merchant Center product feeds, with the Search & SEO app: one feed per storefront and one per
// single-product store, so products can show in Google Shopping. Google fetches the feed from this
// platform address; each item links to the product's live page, on the store's own domain when it has
// one, which is the website the owner claims in Merchant Center. Physical products only: Google
// Shopping doesn't list downloads.

type ProductRow = {
  id: string; store_id: string; storefront_id: string | null; kind: string; slug: string; name: string;
  tagline: string | null; description: string | null; currency: string; page: unknown; brand: unknown;
  shipping_profile_id: string | null; us_shipping?: import("./shipping-countries").UsRule | null;
};
export type FeedItem = {
  id: string; groupId: string | null; title: string; description: string; link: string; image: string | null;
  extraImages: string[]; price: number; salePrice: number | null; currency: string; brand: string;
  color: string | null; size: string | null; shipping: number | null;
  /** The merchant's own Google details (lib/google-product.ts), the same on every option; null when not set. */
  category: number | null; gender: string | null; ageGroup: string | null;
  /** Counted stock ran out (lib/stock.ts). */
  soldOut: boolean;
};

const COLUMNS = "id,store_id,storefront_id,kind,slug,name,tagline,description,currency,page,brand,shipping_profile_id,us_shipping";
const MAX_ITEMS = 5000;

export type FeedApp = "seo" | "pinterest" | "google_merchant";

/** Every option for sale of these products. Read in pages: the database returns at most 1,000 rows at a time. */
export async function activeVariants(productIds: string[]): Promise<ProductVariant[]> {
  const PAGE = 1000, all: ProductVariant[] = [];
  for (let start = 0; start < productIds.length; start += 100)
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await getSupabase().from("product_variants").select("*").in("product_id", productIds.slice(start, start + 100)).eq("active", true)
        .order("product_id").order("position").order("id").range(from, from + PAGE - 1);
      if (error) throw new Error("Could not load products for the feed");
      all.push(...((data ?? []) as ProductVariant[]));
      if ((data ?? []).length < PAGE) break;
    }
  return all;
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const plain = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();

/** One feed item per active variant of each product, in the shape Google's product data asks for. */
async function itemsFor(products: ProductRow[], link: (product: ProductRow) => Promise<string>, brandName: (product: ProductRow) => string): Promise<FeedItem[]> {
  if (!products.length) return [];
  const ids = products.map((product) => product.id);
  const profiles = [...new Set(products.map((product) => product.shipping_profile_id).filter((id): id is string => !!id))];
  const db = getSupabase();
  const [variants, rates, workspace] = await Promise.all([
    activeVariants(ids),
    profiles.length
      ? db.from("shipping_rates").select("*").in("profile_id", profiles).eq("market", "US").eq("active", true)
      : Promise.resolve({ data: [] as ShippingRate[], error: null }),
    // Every feed lists one workspace's products.
    getStore(products[0].store_id),
  ]);
  if (rates.error) throw new Error("Could not load products for the feed");
  const settings = parseShippingSettings(workspace?.shipping_settings);
  const items: FeedItem[] = [];
  for (const product of products) {
    const own = variants.filter((variant) => variant.product_id === product.id && variant.store_id === product.store_id);
    if (!own.length) continue;
    const base = await link(product);
    const photo = (path: string) => productPhotoUrl(path, base);
    let photos: string[] = [];
    let subheadline = "";
    try {
      const hero = parseStorePage(product.page, product.store_id, product.id).sections.find((section) => section.type === "hero");
      if (hero?.type === "hero") {
        photos = hero.data.media.filter((item) => item.kind === "image").map((item) => photo(item.path));
        subheadline = hero.data.subheadline;
      }
    } catch {
      // A page that doesn't read still lists its variants, with their own photos.
    }
    const cheapest = ((rates.data ?? []) as ShippingRate[])
      .filter((rate) => rate.profile_id === product.shipping_profile_id && rate.store_id === product.store_id && rate.currency === product.currency)
      .reduce<number | null>((low, rate) => (low === null || rate.amount < low ? rate.amount : low), null);
    const google = googleListingOf(product.page);
    const { usLive, usFree } = settingsFor(settings, product.us_shipping);
    const description = clip(plain(product.description) || plain(product.tagline) || plain(subheadline) || product.name, 5000);
    for (const variant of own) {
      const options = variant.options ?? {};
      const label = variantLabel(options);
      const ownPhoto = variant.image_path?.startsWith(`${product.store_id}/${product.id}/`) ? photo(variant.image_path) : null;
      const image = ownPhoto ?? photos[0] ?? null;
      const onSale = variant.compare_at_amount !== null && variant.compare_at_amount > variant.price_amount;
      items.push({
        id: variant.id,
        groupId: own.length > 1 ? product.id : null,
        title: clip(label ? `${product.name} - ${label}` : product.name, 150),
        description,
        link: own.length > 1 ? `${base}${base.includes("?") ? "&" : "?"}variant=${variant.id}` : base,
        image,
        extraImages: photos.filter((other) => other !== image).slice(0, 10),
        price: onSale ? variant.compare_at_amount! : variant.price_amount,
        salePrice: onSale ? variant.price_amount : null,
        currency: product.currency.toUpperCase(),
        brand: clip(brandName(product), 70),
        ...googleVariant(google, options),
        category: google.category ?? null,
        gender: google.gender ?? null,
        ageGroup: google.ageGroup ?? null,
        // With live US prices the buyer pays the supplier's, so send the one saved for this option, or none at all:
        // the store's own rates don't apply, and a wrong price can get a product turned down.
        shipping: usFree ? 0 : usLive && supplierShips(variant) ? variant.supplier_shipping ?? null : cheapest,
        soldOut: soldOut(variant),
      });
      if (items.length >= MAX_ITEMS) return items;
    }
  }
  return items;
}

/** Whether the owner turned off "Show in search results" for the product (lib/seo-settings.ts). */
const hidden = (product: ProductRow) => {
  const page = product.page as { seo?: { hidden?: unknown } } | null;
  return page?.seo?.hidden === true;
};

const feedOn = async (storeId: string, app: FeedApp) => { const apps = await shopperApps(storeId); return apps.includes(app) || (app === "seo" && apps.includes("google_merchant")); };

/**
 * A published storefront's feed. Null when there's no such storefront or its workspace hasn't the app.
 * Pinterest catalogues read the same Google-format RSS file, so /feeds/pinterest/<id>.xml is this feed
 * behind the Pinterest app instead of Search & SEO, and /feeds/google/<id>.xml is it behind the Google
 * Merchant Center app, for the data source PodStore sets up there. The first Google addresses (/feeds/sites and
 * /feeds/stores) came with Search & SEO; they answer while either that or Google Merchant Center is installed.
 */
export async function storefrontFeed(storefrontId: string, app: FeedApp = "seo") {
  const { data: row, error } = await getSupabase().from("storefronts").select("id,store_id").eq("id", storefrontId).is("deleted_at", null).maybeSingle();
  if (error) throw new Error("Could not load the storefront for its feed");
  if (!row || !(await feedOn(row.store_id, app)) || !(await storeOnline(row.store_id))) return null;
  const site = await publishedSite(row.store_id, row.id);
  if (!site) return null;
  const { data, error: productError } = await getSupabase().from("products").select(COLUMNS)
    .eq("store_id", row.store_id).eq("storefront_id", row.id).eq("kind", "physical").eq("status", "published").is("deleted_at", null);
  if (productError) throw new Error("Could not load products for the feed");
  const products = ((data ?? []) as ProductRow[])
    .filter((product) => site.productIds.includes(product.id) && !hidden(product))
    .sort((a, b) => site.productIds.indexOf(a.id) - site.productIds.indexOf(b.id));
  const base = await publicSiteUrl(row.store_id, row.id);
  const items = await itemsFor(products, async (product) => `${base}/s/${encodeURIComponent(product.slug)}`, () => site.name);
  return { title: site.name, link: base, items };
}

/**
 * A published single-product store's feed. Null when there's no such store or its workspace hasn't the app.
 * /feeds/pinterest/stores/<id>.xml is this feed behind the Pinterest app instead of Search & SEO.
 */
export async function standaloneFeed(productId: string, app: FeedApp = "seo") {
  const { data, error } = await getSupabase().from("products").select(COLUMNS)
    .eq("id", productId).eq("kind", "physical").eq("status", "published").is("storefront_id", null).is("deleted_at", null).maybeSingle();
  if (error) throw new Error("Could not load the store for its feed");
  const product = data as ProductRow | null;
  if (!product || !(await feedOn(product.store_id, app)) || !(await storeOnline(product.store_id))) return null;
  const link = await publicProductUrl({ ...product, kind: "physical" });
  const brand = (() => {
    try {
      return parseBrand(product.brand, product.store_id, product.id).name || product.name;
    } catch {
      return product.name;
    }
  })();
  const items = hidden(product) ? [] : await itemsFor([product], async () => link, () => brand);
  return { title: brand, link, items };
}

const escapeXml = (text: string) => text.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);
const amount = (minor: number, currency: string) => `${(minor / 100).toFixed(2)} ${currency}`;

/** The feed as the RSS 2.0 file Merchant Center reads. */
export function feedXml(feed: { title: string; link: string; items: FeedItem[] }) {
  const tag = (name: string, value: string | null | undefined) => (value ? [`      <g:${name}>${escapeXml(value)}</g:${name}>`] : []);
  const items = feed.items.map((item) => [
    "    <item>",
    ...tag("id", item.id),
    `      <title>${escapeXml(item.title)}</title>`,
    `      <description>${escapeXml(item.description)}</description>`,
    `      <link>${escapeXml(item.link)}</link>`,
    ...tag("image_link", item.image),
    ...item.extraImages.flatMap((image) => tag("additional_image_link", image)),
    ...tag("availability", item.soldOut ? "out_of_stock" : "in_stock"),
    ...tag("condition", "new"),
    ...tag("price", amount(item.price, item.currency)),
    ...tag("sale_price", item.salePrice === null ? null : amount(item.salePrice, item.currency)),
    ...tag("brand", item.brand),
    ...tag("identifier_exists", "no"),
    ...tag("item_group_id", item.groupId),
    ...tag("google_product_category", item.category === null ? null : String(item.category)),
    ...tag("gender", item.gender),
    ...tag("age_group", item.ageGroup),
    ...tag("color", item.color),
    ...tag("size", item.size),
    ...(item.shipping === null ? [] : [
      "      <g:shipping>",
      "        <g:country>US</g:country>",
      `        <g:price>${amount(item.shipping, item.currency)}</g:price>`,
      "      </g:shipping>",
    ]),
    "    </item>",
  ].join("\n"));
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:g="http://base.google.com/ns/1.0">',
    "  <channel>",
    `    <title>${escapeXml(feed.title)}</title>`,
    `    <link>${escapeXml(feed.link)}</link>`,
    `    <description>${escapeXml(`Products from ${feed.title}`)}</description>`,
    ...items,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}

/** The feed's address on the platform: /feeds/sites/<storefront id>.xml or /feeds/stores/<product id>.xml. */
export function feedPath(target: { storefrontId: string } | { productId: string }) {
  return "storefrontId" in target ? `/feeds/sites/${target.storefrontId}.xml` : `/feeds/stores/${encodeURIComponent(target.productId)}.xml`;
}
