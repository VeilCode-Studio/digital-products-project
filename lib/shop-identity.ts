import type { Metadata } from "next";
import "server-only";
import { getStore } from "./catalog";
import { getEnv } from "./env";
import { STORE_ID } from "./store-config";
import { STORE_UUID } from "./storefront-paths";
import { getSupabase } from "./supabase";
import { publicSiteUrl } from "./site-domains";
import { publicSiteMediaUrls } from "./site-media";
import { brandIconSource, iconVersion, shopIconSource, siteIconSource } from "./site-icons";
import { publicProductUrl } from "./domains";
import type { Order } from "./orders";
import type { Brand } from "./store-themes";
import { publishedSite } from "./storefronts";
import { siteMediaSrc, type SiteLook } from "./store-site";

// The shop a subscriber knows. A workspace can run several storefronts, each its own brand, so emails and
// pages about a sign-up carry the storefront the person signed up on: its name, icon, colours and address.
// The workspace's own name stands in only when there was no storefront.

export type ShopIdentity = {
  /** Names the shop in a link (?shop=): the storefront's id, or the workspace's when there was none. */
  id: string;
  name: string;
  description: string;
  /** The shop's address; null while it isn't published. */
  url: string | null;
  supportEmail: string | null;
  accent: string;
  /** A square PNG on white, which every inbox can show. */
  icon: string | null;
  /** The logo as the shop's own header shows it. */
  logo: string | null;
  look: SiteLook | null;
};

const appUrl = (path: string) => new URL(path, getEnv().APP_URL).toString();

/** The id of a storefront that belongs to this workspace, or null for anything else. */
export async function ownStorefront(raw: unknown, storeId: string) {
  if (typeof raw !== "string" || !STORE_UUID.test(raw)) return null;
  const { data } = await getSupabase().from("storefronts").select("id").eq("id", raw.toLowerCase()).eq("store_id", storeId).is("deleted_at", null).maybeSingle();
  return (data as { id: string } | null)?.id ?? null;
}

async function storefrontIdentity(storeId: string, storefrontId: string, supportEmail: string | null): Promise<ShopIdentity | null> {
  const site = await publishedSite(storeId, storefrontId).catch(() => null);
  if (site) {
    const source = siteIconSource(site);
    return {
      id: storefrontId, name: site.name, description: site.description ?? "", supportEmail, look: site.look, accent: site.look.accent,
      url: await publicSiteUrl(storeId, storefrontId).catch(() => appUrl(`/sites/${storefrontId}`)),
      icon: appUrl(`/api/site-icon/site/${storefrontId}/${iconVersion(source)}/192.png`),
      logo: site.logoPath ? publicSiteMediaUrls(site)[siteMediaSrc(site.logoPath)] ?? null : null,
    };
  }
  // Taken offline since they signed up: still that brand, without a page to link to.
  const { data } = await getSupabase().from("storefronts").select("id, site_draft, site_published").eq("id", storefrontId).eq("store_id", storeId).is("deleted_at", null).maybeSingle();
  const row = data as { site_draft: { name?: string } | null; site_published: { name?: string } | null } | null;
  const name = row?.site_published?.name || row?.site_draft?.name;
  return name ? { id: storefrontId, name, description: "", url: null, supportEmail, accent: "#111111", icon: null, logo: null, look: null } : null;
}

/** The storefront's identity, or the workspace's when there is no storefront. */
export async function shopIdentity(storeId: string, storefrontId?: string | null): Promise<ShopIdentity> {
  const store = await getStore(storeId).catch(() => null);
  const supportEmail = store?.support_email || null;
  const storefront = storefrontId ? await storefrontIdentity(storeId, storefrontId, supportEmail).catch(() => null) : null;
  if (storefront) return storefront;
  const name = store?.name || "This shop";
  return {
    id: storeId, name, description: store?.tagline ?? "", supportEmail, accent: "#111111", logo: null, look: null,
    url: appUrl(storeId === STORE_ID ? "/shop" : `/shops/${storeId}`),
    icon: appUrl(`/api/site-icon/shop/${storeId}/${iconVersion(shopIconSource(name))}/192.png`),
  };
}

type SoldProduct = { id: string; store_id: string; storefront_id: string | null; slug: string; name: string; kind: string; brand: Partial<Brand> | null };

/**
 * The shop an order was placed with, for emails after the sale: the storefront, or a single-product store's
 * own brand, or the workspace. Null only for what PodStore's own shop sold, which signs as PodStore.
 */
export async function orderShop(order: Pick<Order, "store_id" | "product_id" | "cart_snapshot" | "physical_snapshot">): Promise<ShopIdentity | null> {
  const { data } = await getSupabase().from("products").select("id, store_id, storefront_id, slug, name, kind, brand").eq("id", order.product_id).eq("store_id", order.store_id).maybeSingle();
  const product = data as SoldProduct | null;
  const storefrontId = order.cart_snapshot?.storefrontId ?? product?.storefront_id;
  if (storefrontId) return shopIdentity(order.store_id, storefrontId);
  const brand = order.physical_snapshot?.brand;
  if (brand?.name) {
    const source = brandIconSource(product?.brand ?? {}, brand.name);
    return {
      id: order.store_id, name: brand.name, description: "", accent: source.accent, logo: null, look: null,
      supportEmail: brand.supportEmail || (await getStore(order.store_id).catch(() => null))?.support_email || null,
      url: product ? await publicProductUrl({ ...product, kind: "physical" }).catch(() => null) : null,
      icon: product ? appUrl(`/api/site-icon/store/${product.id}/${iconVersion(source)}/192.png`) : null,
    };
  }
  return order.store_id === STORE_ID ? null : shopIdentity(order.store_id);
}

/** Tab title, icon and link preview for a page an email leads to: the shop's, never PodStore's. */
export function shopPageMetadata(shop: ShopIdentity | null, title: string): Metadata {
  const robots = { index: false, follow: false };
  if (!shop) return { title: { absolute: title }, robots };
  const full = `${title} | ${shop.name}`;
  return {
    title: { absolute: full }, description: shop.name, robots,
    openGraph: { title: full, description: shop.name, siteName: shop.name, type: "website" },
    twitter: { card: "summary", title: full, description: shop.name },
    ...(shop.icon ? { icons: { icon: shop.icon, apple: shop.icon } } : {}),
  };
}

/** The shop a page's ?shop= names. Only what a published shop already shows everyone; null for anything else. */
export async function shopFromLink(raw: unknown): Promise<ShopIdentity | null> {
  if (typeof raw !== "string" || !STORE_UUID.test(raw)) return null;
  const id = raw.toLowerCase();
  const db = getSupabase();
  const { data: storefront } = await db.from("storefronts").select("id, store_id, site_published").eq("id", id).is("deleted_at", null).maybeSingle();
  if (storefront) return storefront.site_published ? shopIdentity(storefront.store_id, storefront.id) : null;
  const { data: store } = await db.from("stores").select("id").eq("id", id).maybeSingle();
  return store ? shopIdentity(id) : null;
}
