import "server-only";
import { STORE_ID } from "./store-config";
import { getSupabase } from "./supabase";
import { featureEnabled } from "./platform-features";
import { appInstalled } from "./workspace-apps";
import { pixelsWithServerEvents } from "./tiktok";
import { metaPixelsWithServerEvents } from "./meta";
import { pinterestConfigured, pinterestTracking } from "./pinterest";
import { feedPath } from "./google-feed";
import { filterSites, paginate, type TrackingQuery } from "./ads-tracking-query";

export type ChannelKey = "tiktok" | "meta" | "pinterest" | "google";
/** server: browser and server events; browser: browser only; off: not set up; none: this channel doesn't apply here. */
export type ChannelState = "server" | "browser" | "off" | "none";
export type ChannelCell = {
  state: ChannelState; detail: string; href: string | null; external?: boolean;
  /** The short word shown in the table, and whether it is something to do ("Set up") rather than a status. */
  label: string; action?: boolean;
  /** The last characters of a pixel ID, shown under the label so two places can be told apart. */
  tail?: string;
  /** A storefront pixel edited right in the drawer (components/tracking/pixel-editor.tsx). */
  edit?: { storefrontId: string; channel: "tiktok" | "meta"; pixelId: string | null };
};
export type TrackedSite = {
  id: string; name: string; kind: "storefront" | "store"; published: boolean;
  /** Short, upper-case start of the ID, so two places with the same name can be told apart. */
  code: string;
  /** Lower-case text the search looks through: name, ID and the products sold there. */
  terms: string;
  channels: Record<ChannelKey, ChannelCell>;
};
export type ChannelSummary = { key: ChannelKey; name: string; what: string; on: number; of: number; server: boolean; setupHref: string | null; setupLabel: string | null };

export const CHANNEL_NAMES: Record<ChannelKey, string> = { tiktok: "TikTok pixel", meta: "Meta pixel", pinterest: "Pinterest tag", google: "Google feed" };

type StorefrontRow = {
  id: string; tiktok_pixel_id?: string | null; meta_pixel_id?: string | null;
  pub_name?: string | null; draft_name?: string | null;
  // A full row (as the test database returns) carries the whole site instead of the two names.
  site_published?: { name?: string } | null; site_draft?: { name?: string } | null;
};
type ProductRow = {
  id: string; name: string; status: string; storefront_id?: string | null;
  brand_name?: string | null; tiktok?: string | null; meta?: string | null;
  brand?: { name?: string; tiktokPixelId?: string | null; metaPixelId?: string | null } | null;
};

/**
 * Only the columns Ads tracking needs: a storefront's two names and pixel IDs, a product's brand name and pixel IDs,
 * never the full site or store page, which can be tens of kilobytes each.
 */
async function loadPlaces(storeId: string) {
  const db = getSupabase();
  const storefronts = (await featureEnabled("storefronts").catch(() => false))
    ? await db.from("storefronts").select("id,tiktok_pixel_id,meta_pixel_id,pub_name:site_published->>name,draft_name:site_draft->>name")
      .eq("store_id", storeId).is("deleted_at", null).order("created_at")
    : { data: [], error: null };
  const products = await db.from("products").select("id,name,status,storefront_id,brand_name:brand->>name,tiktok:brand->>tiktokPixelId,meta:brand->>metaPixelId")
    .eq("store_id", storeId).eq("kind", "physical").is("deleted_at", null).order("sort_order");
  return {
    storefronts: storefronts.error ? [] : (storefronts.data ?? []) as unknown as StorefrontRow[],
    products: products.error ? [] : (products.data ?? []) as unknown as ProductRow[],
  };
}

const codeOf = (id: string) => `#${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;

/**
 * Every place a workspace sells, with each ad channel's measurement: TikTok and Meta pixels (per storefront, edited
 * in the drawer, and per single-product store, in its Brand tab), the Pinterest tag (per storefront, in the Pinterest
 * app) and the Google Shopping feed (Search & SEO app). Other cells link to where that setting is changed.
 */
export async function adsTracking(storeId: string): Promise<{ sites: TrackedSite[]; channels: ChannelSummary[] }> {
  const platform = storeId === STORE_ID;
  const [places, seo, pinterestApp] = await Promise.all([
    loadPlaces(storeId),
    appInstalled(storeId, "seo").catch(() => false),
    pinterestConfigured() ? appInstalled(storeId, "pinterest").catch(() => false) : false,
  ]);
  const pinterest = pinterestApp ? await pinterestTracking(storeId).catch(() => new Map()) : new Map();
  const tiktokServer = new Set(platform ? pixelsWithServerEvents() : []);
  const metaServer = new Set(platform ? metaPixelsWithServerEvents() : []);
  const none = (detail: string): ChannelCell => ({ state: "none", detail, href: null, label: "N/A" });
  // Pixel IDs run to 20 characters; the last six are enough to tell two apart in a table.
  const tail = (id: string) => id.length > 8 ? `…${id.slice(-6)}` : id;
  const sites: TrackedSite[] = [];
  const productNames = new Map<string, string[]>();
  for (const product of places.products) if (product.storefront_id) productNames.set(product.storefront_id, [...(productNames.get(product.storefront_id) ?? []), product.name]);

  const sitePixel = (storefrontId: string, channel: "tiktok" | "meta", id: string | null): ChannelCell => id
    ? { state: "browser", label: "Browser", tail: tail(id), detail: `Pixel ${tail(id)} · reports from the shopper's browser.`, href: null, edit: { storefrontId, channel, pixelId: id } }
    : { state: "off", label: "Set up", action: true, detail: `Add your ${channel === "tiktok" ? "TikTok" : "Meta"} pixel ID.`, href: null, edit: { storefrontId, channel, pixelId: null } };

  for (const row of places.storefronts) {
    const pubName = row.pub_name ?? row.site_published?.name ?? null, draftName = row.draft_name ?? row.site_draft?.name ?? null;
    if (pubName === null && draftName === null) continue;
    const published = pubName !== null;
    const name = (pubName ?? draftName ?? "").trim() || "Untitled storefront";
    const tag = pinterest.get(row.id);
    sites.push({
      id: row.id, name, kind: "storefront", published, code: codeOf(row.id),
      terms: [name, row.id, ...(productNames.get(row.id) ?? [])].join(" ").toLowerCase(),
      channels: {
        tiktok: sitePixel(row.id, "tiktok", row.tiktok_pixel_id ?? null),
        meta: sitePixel(row.id, "meta", row.meta_pixel_id ?? null),
        pinterest: !pinterestApp ? { state: "off", label: "Set up", action: true, detail: "Install the Pinterest app to add the tag.", href: "/admin/pinterest" }
          : tag?.tagId ? { state: tag.server ? "server" : "browser", label: tag.server ? "Browser + server" : "Browser", detail: tag.server ? "Tag and server purchase events." : "Tag only. Add the conversion token for server events.", href: "/admin/pinterest?tab=settings" }
          : { state: "off", label: "Set up", action: true, detail: "Add your Pinterest tag ID in the Pinterest app.", href: "/admin/pinterest?tab=settings" },
        google: !seo ? { state: "off", label: "Set up", action: true, detail: "Install Search & SEO for a Google Shopping feed.", href: "/admin/apps" }
          : published ? { state: "server", label: "Feed ready", detail: "Feed ready for Merchant Center.", href: feedPath({ storefrontId: row.id }), external: true }
          : { state: "off", label: "Unpublished", detail: "The feed starts when you publish.", href: `/admin/site/${row.id}` },
      },
    });
  }

  for (const product of places.products.filter((p) => !p.storefront_id)) {
    const brandName = (product.brand_name ?? product.brand?.name ?? "").trim();
    const tiktokId = product.tiktok ?? product.brand?.tiktokPixelId ?? null, metaId = product.meta ?? product.brand?.metaPixelId ?? null;
    const name = brandName || product.name, published = product.status === "published";
    const pixel = (id: string | null, server: Set<string>, label: string): ChannelCell => id
      ? { state: server.has(id) ? "server" : "browser", label: server.has(id) ? "Browser + server" : "Browser", tail: tail(id),
        detail: server.has(id) ? `${label} ${tail(id)} · browser and server purchases.` : `${label} ${tail(id)} · reports from the shopper's browser.`, href: `/admin/products/${product.id}#brand` }
      : { state: "off", label: "Set up", action: true, detail: `Add your ${label} ID in the store's Brand tab.`, href: `/admin/products/${product.id}#brand` };
    sites.push({
      id: product.id, name, kind: "store", published, code: codeOf(product.id),
      terms: [name, product.name, product.id].join(" ").toLowerCase(),
      channels: {
        tiktok: pixel(tiktokId, tiktokServer, "Pixel"),
        meta: pixel(metaId, metaServer, "Pixel"),
        pinterest: none("The Pinterest tag is set per storefront."),
        google: !seo ? { state: "off", label: "Set up", action: true, detail: "Install Search & SEO for a Google Shopping feed.", href: "/admin/apps" }
          : published ? { state: "server", label: "Feed ready", detail: "Feed ready for Merchant Center.", href: feedPath({ productId: product.id }), external: true }
          : { state: "off", label: "Unpublished", detail: "The feed starts when you publish.", href: `/admin/products/${product.id}` },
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

/** One page of the list: only these rows reach the browser, however many places the workspace has. */
export async function adsTrackingPage(storeId: string, query: TrackingQuery) {
  const { sites, channels } = await adsTracking(storeId);
  // The tab counts follow the other filters, so each tab shows how many matches are waiting in it.
  const matching = filterSites(sites, query, { ignoreTab: true });
  const counts = { all: matching.length, storefronts: matching.filter((s) => s.kind === "storefront").length, stores: matching.filter((s) => s.kind === "store").length };
  const filtered = filterSites(sites, query);
  const { rows, page, pages } = paginate(filtered, query.page, query.size);
  return { rows: rows.map((site) => ({ ...site, terms: "" })), total: filtered.length, everything: sites.length, counts, page, pages, size: query.size, channels };
}
