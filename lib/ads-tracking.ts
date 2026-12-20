import "server-only";
import { STORE_ID } from "./store-config";
import { listProducts } from "./catalog";
import { listStorefronts } from "./storefronts";
import { appInstalled } from "./workspace-apps";
import { parseBrand } from "./store-themes";
import { pixelsWithServerEvents } from "./tiktok";
import { metaPixelsWithServerEvents } from "./meta";
import { pinterestConfigured, pinterestTracking } from "./pinterest";
import { feedPath } from "./google-feed";

export type ChannelKey = "tiktok" | "meta" | "pinterest" | "google";
/** server: browser and server events; browser: browser only; off: not set up; none: this channel doesn't apply here. */
export type ChannelState = "server" | "browser" | "off" | "none";
export type ChannelCell = {
  state: ChannelState; detail: string; href: string | null; external?: boolean;
  /** A storefront pixel edited right on the page (components/tracking/pixel-cell.tsx). */
  edit?: { storefrontId: string; channel: "tiktok" | "meta"; pixelId: string | null };
};
export type TrackedSite = { id: string; name: string; kind: "storefront" | "store"; published: boolean; channels: Record<ChannelKey, ChannelCell> };
export type ChannelSummary = { key: ChannelKey; name: string; what: string; on: number; of: number; server: boolean; setupHref: string | null; setupLabel: string | null };

export const CHANNEL_NAMES: Record<ChannelKey, string> = { tiktok: "TikTok pixel", meta: "Meta pixel", pinterest: "Pinterest tag", google: "Google feed" };

/**
 * Every place a workspace sells, with each ad channel's measurement: TikTok and Meta pixels (per storefront, edited
 * here, and per single-product store, in its Brand tab), the Pinterest tag (per storefront, in the Pinterest app) and
 * the Google Shopping feed (Search & SEO app). Other cells link to where that setting is changed.
 */
export async function adsTracking(storeId: string): Promise<{ sites: TrackedSite[]; channels: ChannelSummary[] }> {
  const platform = storeId === STORE_ID;
  const [products, storefronts, seo, pinterestApp] = await Promise.all([
    listProducts(false, "physical", storeId),
    listStorefronts(storeId).catch(() => []),
    appInstalled(storeId, "seo").catch(() => false),
    pinterestConfigured() ? appInstalled(storeId, "pinterest").catch(() => false) : false,
  ]);
  const pinterest = pinterestApp ? await pinterestTracking(storeId).catch(() => new Map()) : new Map();
  const tiktokServer = new Set(platform ? pixelsWithServerEvents() : []);
  const metaServer = new Set(platform ? metaPixelsWithServerEvents() : []);
  const none = (detail: string): ChannelCell => ({ state: "none", detail, href: null });
  const sites: TrackedSite[] = [];
  // Storefront pixels run in the browser; server purchase events exist only for single-product stores' pixels.
  // Pixel IDs run to 20 characters and would break across lines in a table cell; the last six identify it.
  const tail = (id: string) => id.length > 8 ? `…${id.slice(-6)}` : id;
  const sitePixel = (storefrontId: string, channel: "tiktok" | "meta", id: string | null): ChannelCell => ({
    state: id ? "browser" : "off", href: null, edit: { storefrontId, channel, pixelId: id },
    detail: id ? `Pixel ${tail(id)}` : `Add your ${channel === "tiktok" ? "TikTok" : "Meta"} pixel ID`,
  });

  for (const row of storefronts) {
    const site = row.site_published ?? row.site_draft;
    if (!site) continue;
    const published = !!row.site_published;
    const tag = pinterest.get(row.id);
    sites.push({
      id: row.id, name: site.name || "Untitled storefront", kind: "storefront", published,
      channels: {
        tiktok: sitePixel(row.id, "tiktok", row.tiktok_pixel_id ?? null),
        meta: sitePixel(row.id, "meta", row.meta_pixel_id ?? null),
        pinterest: !pinterestApp ? { state: "off", detail: "Install the Pinterest app to add the tag.", href: "/admin/pinterest" }
          : tag?.tagId ? { state: tag.server ? "server" : "browser", detail: tag.server ? "Tag and server purchase events" : "Tag only: add the conversion token for server events", href: "/admin/pinterest?tab=settings" }
          : { state: "off", detail: "Add your Pinterest tag ID in the Pinterest app.", href: "/admin/pinterest?tab=settings" },
        google: !seo ? { state: "off", detail: "Install Search & SEO for a Google Shopping feed.", href: "/admin/apps" }
          : published ? { state: "server", detail: "Feed ready for Merchant Center", href: feedPath({ storefrontId: row.id }), external: true }
          : { state: "off", detail: "The feed starts when you publish.", href: `/admin/site/${row.id}` },
      },
    });
  }

  for (const product of products.filter((p) => !p.storefront_id)) {
    let brand: { name: string; tiktokPixelId: string | null; metaPixelId: string | null } | null = null;
    try { brand = parseBrand(product.brand, storeId, product.id); } catch { brand = null; }
    const published = product.status === "published";
    const pixel = (id: string | null | undefined, server: Set<string>, label: string): ChannelCell => id
      ? { state: server.has(id) ? "server" : "browser", detail: server.has(id) ? `${label} ${tail(id)} · server purchases too` : `${label} ${tail(id)}`, href: `/admin/products/${product.id}#brand` }
      : { state: "off", detail: `Add your ${label} ID in the store's Brand tab.`, href: `/admin/products/${product.id}#brand` };
    sites.push({
      id: product.id, name: brand?.name || product.name, kind: "store", published,
      channels: {
        tiktok: pixel(brand?.tiktokPixelId, tiktokServer, "Pixel"),
        meta: pixel(brand?.metaPixelId, metaServer, "Pixel"),
        pinterest: none("The Pinterest tag is set per storefront."),
        google: !seo ? { state: "off", detail: "Install Search & SEO for a Google Shopping feed.", href: "/admin/apps" }
          : published ? { state: "server", detail: "Feed ready for Merchant Center", href: feedPath({ productId: product.id }), external: true }
          : { state: "off", detail: "The feed starts when you publish.", href: `/admin/products/${product.id}` },
      },
    });
  }

  const summary = (key: ChannelKey, what: string, setupHref: string | null, setupLabel: string | null): ChannelSummary => {
    const cells = sites.map((s) => s.channels[key]).filter((c) => c.state !== "none");
    return { key, name: CHANNEL_NAMES[key], what, on: cells.filter((c) => c.state !== "off").length, of: cells.length, server: cells.some((c) => c.state === "server"), setupHref, setupLabel };
  };
  return {
    sites,
    channels: [
      summary("tiktok", "Views, checkouts and purchases for TikTok ads.", null, null),
      summary("meta", "Views, checkouts and purchases for Facebook and Instagram ads.", null, null),
      summary("pinterest", "Visits and purchases for Pinterest ads and shoppable Pins.", pinterestApp ? "/admin/pinterest?tab=settings" : "/admin/pinterest", pinterestApp ? "Pinterest settings" : "Install Pinterest"),
      summary("google", "Your products listed free on Google Shopping.", seo ? null : "/admin/apps", seo ? null : "Install Search & SEO"),
    ],
  };
}
