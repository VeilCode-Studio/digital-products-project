// Where a merchant's links lead (short links, affiliate links, "Copy link"), and the address each one is
// given on: the store's own domain when it's connected, otherwise PodStore's. A link never falls back to
// PodStore's homepage: when what it opened is gone, it opens the storefront it belonged to, then the
// workspace's main store.
import "server-only";
import { getCatalogProduct, listProducts, productChannelAvailable } from "./catalog";
import { domainProduct, publicProductUrl } from "./domains";
import { getEnv } from "./env";
import { HttpError } from "./http";
import { publicSiteUrl, siteDomain } from "./site-domains";
import { listStorefronts, publishedSite } from "./storefronts";
import { shopState } from "./shop-state";
import { getSupabase } from "./supabase";
import type { LinkChoice } from "./link-choices";
import { saleOver, saleRunning, saleState, type Sale } from "./sales-shared";

export type LinkTarget = { product_id: string | null; storefront_id?: string | null; collection_id?: string | null; sale_id?: string | null };

const appUrl = () => new URL(getEnv().APP_URL);
/** Whether an address is on PodStore's own host rather than a store's. */
export const onPlatform = (url: string) => new URL(url).hostname === appUrl().hostname;
/** The site a link is given on: the store's own domain, or `platform` (PodStore's link address). */
export const linkBase = (url: string, platform: string) => (onPlatform(url) ? platform : new URL(url).origin);

const quietly = <T,>(work: Promise<T>) => work.catch(() => null);

/** A published storefront's address, or null when shoppers can't open it. */
async function storefrontUrl(storeId: string, storefrontId: string | null | undefined) {
  if (!storefrontId || !(await quietly(publishedSite(storeId, storefrontId)))) return null;
  return publicSiteUrl(storeId, storefrontId);
}

async function mainFront(storeId: string) {
  const live = ((await quietly(listStorefronts(storeId))) ?? []).filter((row) => row.site_published);
  return live.find((row) => row.is_primary) ?? live[0] ?? null;
}
/** The workspace's main store: its first published storefront, or the page listing everything it sells. */
export async function workspaceHome(storeId: string) {
  const front = await mainFront(storeId);
  return (front && (await storefrontUrl(storeId, front.id))) || new URL(`/shops/${storeId}`, appUrl()).href;
}

async function liveProduct(storeId: string, id: string | null) {
  const product = id ? await quietly(getCatalogProduct(id, storeId)) : null;
  const live = !!product && product.status === "published" && (await productChannelAvailable(product).catch(() => false));
  return { product, url: live ? await publicProductUrl(product!) : null };
}

/** Where a sale opens: its collection, its one product, or everything. */
export const saleTarget = (sale: Pick<Sale, "scope" | "collection_id" | "product_ids">) =>
  sale.scope === "collection" ? `collection:${sale.collection_id}` : sale.scope === "products" && sale.product_ids.length === 1 ? `product:${sale.product_ids[0]}` : "shop";

/** The page a sale opens, with its code ready for the bag. Null when shoppers can't open the storefront. */
export async function saleUrl(sale: Sale): Promise<string | null> {
  const site = await publishedSite(sale.store_id, sale.storefront_id).catch(() => null);
  if (!site) return null;
  const front = await publicSiteUrl(sale.store_id, sale.storefront_id), root = front.replace(/\/$/, "");
  const [kind, id] = saleTarget(sale).split(":");
  let page = root;
  if (kind === "collection") { const entry = site.collections.find((collection) => collection.id === id); if (entry) page = `${root}/collections/${entry.slug}`; }
  if (kind === "product") { const product = (await listProducts(true, undefined, sale.store_id, sale.storefront_id)).find((entry) => entry.id === id); if (product) page = `${root}/${product.kind === "physical" ? "s" : "p"}/${encodeURIComponent(product.slug)}`; }
  const url = new URL(page);
  url.searchParams.set("code", sale.code);
  return url.href;
}
const saleRow = async (storeId: string, id: string) => {
  const { data } = await getSupabase().from("sales").select("*").eq("store_id", storeId).eq("id", id).maybeSingle();
  return data as Sale | null;
};

/** The page a link opens right now. */
export async function landingUrl(storeId: string, target: LinkTarget) {
  // A sale's link opens the sale while it runs, and its storefront before and after.
  const sale = target.sale_id ? await quietly(saleRow(storeId, target.sale_id)) : null;
  const selling = sale && saleRunning(sale) ? await quietly(saleUrl(sale)) : null;
  if (selling) return selling;
  const { product, url } = await liveProduct(storeId, target.product_id);
  if (url) return url;
  const frontId = target.storefront_id ?? product?.storefront_id;
  const front = await storefrontUrl(storeId, frontId);
  if (!front) return workspaceHome(storeId);
  const collection = target.collection_id ? (await publishedSite(storeId, frontId!))?.collections.find((entry) => entry.id === target.collection_id) : null;
  return collection ? `${front.replace(/\/$/, "")}/collections/${collection.slug}` : front;
}

/** The storefront a link opens right now, by the same steps as landingUrl. Null for a product sold outside them all. */
export async function landingStorefront(storeId: string, target: LinkTarget): Promise<string | null> {
  const { product, url } = await liveProduct(storeId, target.product_id);
  if (url) return product!.storefront_id ?? null;
  const frontId = target.storefront_id ?? product?.storefront_id;
  if (frontId && (await quietly(publishedSite(storeId, frontId)))) return frontId;
  return (await mainFront(storeId))?.id ?? null;
}

/** The store a link belongs to, which is where it goes while it's paused. A single-product store is its own page. */
export async function ownStoreUrl(storeId: string, target: LinkTarget) {
  const { product, url } = await liveProduct(storeId, target.product_id);
  if (url && !product!.storefront_id) return url;
  return (await storefrontUrl(storeId, target.storefront_id ?? product?.storefront_id)) ?? workspaceHome(storeId);
}

export type LinkHost = { storeId: string; home: string };
/** The store whose own domain this request came to, or null on PodStore's address. */
export async function linkHost(req: Request): Promise<LinkHost | null> {
  const url = new URL(req.url), host = req.headers.get("host") ?? url.host, hostname = host.split(":")[0].toLowerCase();
  if (hostname === appUrl().hostname) return null;
  const site = await siteDomain(hostname);
  const storeId = site?.storeId ?? (await domainProduct(hostname))?.store_id;
  if (!storeId) return null;
  const protocol = req.headers.get("x-forwarded-proto")?.split(",")[0] ?? url.protocol.replace(":", "");
  return { storeId, home: `${protocol === "http" ? "http" : "https"}://${host}/` };
}

/** Everything a workspace's links can open, with the address each one's links are given on. */
export async function linkChoices(storeId: string, platform: string): Promise<LinkChoice[]> {
  const [products, fronts, home, sales] = await Promise.all([
    listProducts(false, undefined, storeId), listStorefronts(storeId), workspaceHome(storeId),
    getSupabase().from("sales").select("*").eq("store_id", storeId).order("created_at", { ascending: false }).limit(50),
  ]);
  const byId = new Map(fronts.map((row) => [row.id, row]));
  const urls = new Map(await Promise.all(fronts.map(async (row) => [row.id, await publicSiteUrl(storeId, row.id)] as const)));
  const name = (id: string) => { const row = byId.get(id); return row?.site_draft?.name ?? row?.site_published?.name ?? "Storefront"; };
  const several = fronts.length > 1;
  return [
    ...fronts.map((row): LinkChoice => ({
      value: `storefront:${row.id}`, group: "Storefronts", label: name(row.id), base: linkBase(urls.get(row.id)!, platform),
      ...(row.site_published ? {} : { off: "This storefront isn't published yet, so the link opens your main store until it is." }),
    })),
    ...fronts.flatMap((row) => {
      const live = new Set(row.site_published?.collections?.map((entry) => entry.id));
      return ((row.site_draft ?? row.site_published)?.collections ?? []).map((entry): LinkChoice => ({
        value: `collection:${row.id}:${entry.id}`, group: "Collections", label: several ? `${entry.name} · ${name(row.id)}` : entry.name, base: linkBase(urls.get(row.id)!, platform),
        ...(live.has(entry.id) ? {} : { off: "This collection isn't published yet, so the link opens the storefront until it is." }),
      }));
    }),
    ...(await Promise.all(products.map(async (product): Promise<LinkChoice> => {
      const front = product.storefront_id ? byId.get(product.storefront_id) : null;
      // Its storefront was deleted, so it has no address of its own. Links already on it open the main store.
      const orphan = !!product.storefront_id && !front;
      const url = front ? urls.get(front.id)! : orphan ? home : (await quietly(publicProductUrl(product))) ?? home;
      const state = shopState(product, front);
      return {
        value: `product:${product.id}`, group: "Products", label: several && front ? `${product.name} · ${name(front.id)}` : product.name, base: linkBase(url, platform),
        ...(state === "live" ? {} : { off: `Shoppers can't open this product yet, so the link opens ${front?.site_published ? "its storefront" : "your main store"} until they can.` }),
        ...(orphan ? { hidden: true, off: "This product's storefront was deleted, so the link opens your main store." } : {}),
      };
    }))),
    ...((sales.data ?? []) as Sale[]).flatMap((sale): LinkChoice[] => byId.has(sale.storefront_id) ? [{
      value: `sale:${sale.id}`, group: "Sales", label: several ? `${sale.name} · ${name(sale.storefront_id)}` : sale.name, base: linkBase(urls.get(sale.storefront_id)!, platform),
      ...(saleRunning(sale) ? {} : { off: saleOver(sale) ? "This sale is over, so the link opens the storefront." : `This sale ${saleState(sale) === "Scheduled" ? "hasn't begun" : "hasn't been started"} yet, so the link opens the storefront until it does.` }),
      ...(saleOver(sale) ? { hidden: true } : {}),
    }] : []),
    // Only for links made before storefronts could be chosen.
    { value: "home", group: "Storefronts", label: "Your main store", base: linkBase(home, platform), hidden: fronts.length > 0 || products.length > 0 },
  ];
}

/** Reads a choice back into what a link stores, refusing anything that isn't this workspace's. */
export async function parseTarget(value: unknown, storeId: string): Promise<Required<LinkTarget>> {
  const none = { product_id: null, storefront_id: null, collection_id: null, sale_id: null };
  if (value === undefined || value === null || value === "" || value === "home") return none;
  const [kind, id, collection] = String(value).slice(0, 300).split(":");
  if (kind === "product" && id) {
    if (await getCatalogProduct(id, storeId)) return { ...none, product_id: id };
    throw new HttpError(400, "Choose one of your products.");
  }
  if (kind === "sale" && id && /^[0-9a-f-]{36}$/i.test(id)) {
    const sale = await saleRow(storeId, id);
    if (sale) return { ...none, storefront_id: sale.storefront_id, sale_id: sale.id };
    throw new HttpError(400, "Choose one of your sales.");
  }
  if ((kind === "storefront" || kind === "collection") && id) {
    const front = (await listStorefronts(storeId)).find((row) => row.id === id);
    if (!front) throw new HttpError(400, "Choose one of your storefronts.");
    if (kind === "storefront") return { ...none, storefront_id: id };
    const known = [...(front.site_draft?.collections ?? []), ...(front.site_published?.collections ?? [])].some((entry) => entry.id === collection);
    if (known) return { ...none, storefront_id: id, collection_id: collection };
    throw new HttpError(400, "Choose one of your collections.");
  }
  throw new HttpError(400, "Choose what the link opens.");
}
