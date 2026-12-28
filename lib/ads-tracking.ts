import "server-only";
import { STORE_ID } from "./store-config";
import { getSupabase } from "./supabase";
import { getEnv } from "./env";
import { featureEnabled } from "./platform-features";
import { appInstalled } from "./workspace-apps";
import { pixelsWithServerEvents } from "./tiktok";
import { metaPixelsWithServerEvents } from "./meta";
import { pinterestAccount, pinterestConfigured, pinterestTracking } from "./pinterest";
import { googleMerchantLinks } from "./google-merchant";
import { sameWebsite } from "./google-merchant-shared";
import { domainsEnabled } from "./domains";
import { storefrontPath } from "./domain-rules";
import type { SearchConsoleSite } from "./search-console";
import { CHANNEL_NAMES, filterSites, isOn, paginate, TRACKING_KEYS, type TrackingQuery } from "./ads-tracking-query";

// Channels (/admin/channels): what each store is connected to, worked out from saved data without asking Google or
// Pinterest, so the page is quick. Anything claimed at one address stops counting when the store moves to another.

export type ChannelKey = "google" | "pinterest" | "console" | "tiktok" | "meta";
/**
 * server: working (for a pixel, browser and server events); browser: working, from the browser only; partial: started,
 * with a step left; attention: it worked and needs another look; off: not set up; none: doesn't apply here.
 */
export type ChannelState = "server" | "browser" | "partial" | "attention" | "off" | "none";
/** What the steps for connecting a website need to know (components/tracking/website-steps.tsx). */
export type WebsiteSetup = {
  channel: "console" | "pinterest"; place: string; address: string;
  /** What Domains calls this store, to connect a domain to it. */
  domainFor: string;
  /** On the store's own domain, rather than a page of PodStore's. */
  own: boolean;
  /** The channel's tag is on the store. */
  tagged: boolean; done: boolean;
  /** PodStore can get the tag itself from the account the merchant connected. */
  auto: boolean;
  /** The merchant's account with the channel is connected here. Always true for Search Console, which needs none. */
  connected: boolean;
};
export type ChannelCell = {
  state: ChannelState; detail: string; href: string | null; external?: boolean;
  /** The short word shown in the table, and whether it is something to do ("Set up") rather than a status. */
  label: string; action?: boolean;
  /** What the link does, when the channel is set up on another page. */
  linkLabel?: string;
  /** The one thing to do next, in plain words; absent when there is nothing left. */
  next?: string;
  /** The last characters of a pixel ID, shown under the label so two places can be told apart. */
  tail?: string;
  /** A storefront pixel edited right in the drawer (components/tracking/pixel-editor.tsx). */
  edit?: { storefrontId: string; channel: "tiktok" | "meta"; pixelId: string | null };
  website?: WebsiteSetup;
  /** The host the merchant has claimed or added there, which can be an address the store has since left. */
  claimedAt?: string;
};
export type TrackedSite = {
  id: string; name: string; kind: "storefront" | "store"; published: boolean;
  /** The address shoppers use now. */
  url: string;
  /** Short, upper-case start of the ID, so two places with the same name can be told apart. */
  code: string;
  /** Lower-case text the search looks through: name, ID and the products sold there. */
  terms: string;
  channels: Record<ChannelKey, ChannelCell>;
};
export type ChannelSummary = { key: ChannelKey; name: string; on: number; of: number; attention: number; server: boolean };

export { CHANNEL_NAMES };

type StorefrontRow = {
  id: string; tiktok_pixel_id?: string | null; meta_pixel_id?: string | null;
  pub_name?: string | null; draft_name?: string | null; google_code?: string | null;
  // A full row (as the test database returns) carries the whole site instead of the two names.
  site_published?: { name?: string; googleVerification?: string } | null; site_draft?: { name?: string } | null;
};
type ProductRow = {
  id: string; slug: string; name: string; status: string; storefront_id?: string | null; google_code?: string | null; page?: { googleVerification?: string } | null;
  brand_name?: string | null; tiktok?: string | null; meta?: string | null;
  brand?: { name?: string; tiktokPixelId?: string | null; metaPixelId?: string | null } | null;
};

/**
 * Only the columns Channels needs: a storefront's two names and pixel IDs, a product's brand name and pixel IDs,
 * never the full site or store page, which can be tens of kilobytes each.
 */
async function loadPlaces(storeId: string) {
  const db = getSupabase();
  const storefronts = (await featureEnabled("storefronts").catch(() => false))
    ? await db.from("storefronts").select("id,tiktok_pixel_id,meta_pixel_id,pub_name:site_published->>name,draft_name:site_draft->>name,google_code:site_published->>googleVerification")
      .eq("store_id", storeId).is("deleted_at", null).order("created_at")
    : { data: [], error: null };
  const [products, domains, consoles] = await Promise.all([
    db.from("products").select("id,slug,name,status,storefront_id,brand_name:brand->>name,tiktok:brand->>tiktokPixelId,meta:brand->>metaPixelId,google_code:page->>googleVerification")
      .eq("store_id", storeId).eq("kind", "physical").is("deleted_at", null).order("sort_order"),
    domainsEnabled() ? db.from("store_domains").select("hostname,storefront_id,product_id").eq("store_id", storeId).eq("role", "primary").eq("status", "active") : { data: [], error: null },
    db.from("search_console_sites").select("*").eq("store_id", storeId),
  ]);
  return {
    storefronts: storefronts.error ? [] : (storefronts.data ?? []) as unknown as StorefrontRow[],
    products: products.error ? [] : (products.data ?? []) as unknown as ProductRow[],
    // Without the addresses every claim would look out of date, so that failure is an error rather than a wrong answer.
    domains: (() => { if (domains.error) throw new Error("Could not load the store's domains"); return (domains.data ?? []) as { hostname: string; storefront_id?: string | null; product_id: string | null }[]; })(),
    consoles: new Map((consoles.error ? [] : (consoles.data ?? []) as SearchConsoleSite[]).map((row) => [row.place, row])),
  };
}

const codeOf = (id: string) => `#${id.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
const bare = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");
const claimedAt = (url: string | null | undefined) => (url && URL.canParse(url) ? { claimedAt: new URL(url).hostname } : {});
const DAY = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

type Google = Awaited<ReturnType<typeof googleMerchantLinks>>;
type Where = { id: string; domainFor: string; url: string; own: boolean; published: boolean; editor: string };
const unpublished = (where: Where, then: string): ChannelCell => ({ state: "off", label: "Unpublished", detail: `${then} starts when you publish.`, next: "Publish this store first.", href: where.editor, linkLabel: "Open the editor" });

function googleCell(where: Where, app: boolean, google: Google): ChannelCell {
  const href = `/admin/google-merchant?shop=${encodeURIComponent(where.id)}`;
  const todo = (detail: string, next: string, linkLabel: string, started = false): ChannelCell => ({ state: started ? "partial" : "off", label: started ? "Finish setup" : "Set up", action: !started, detail, next, href, linkLabel });
  if (!app) return todo("List your products on Google for free.", "Install the Google Merchant Center app.", "Install Google Merchant");
  if (!where.published) return unpublished(where, "Your product feed");
  const link = google.links.get(where.id), moved = !!link?.claimed_at && !sameWebsite(link.website, where.url);
  if (!google.connection) return todo("List your products on Google for free.", "Connect your Google account.", "Connect Google");
  if (google.connection.status === "reconnect") return { state: "attention", label: "Reconnect", detail: "Google's approval has ended. Google still reads your feed, but PodStore can't check or change anything there.", next: "Approve Google again.", href, linkLabel: "Reconnect Google" };
  if (moved) return { state: "attention", label: "New address", detail: `You claimed ${bare(link.website!)}, but this store is now at ${bare(where.url)}. Google may stop showing its products.`, next: "Claim the new address.", href, linkLabel: "Claim the new address" };
  if (!link?.account_id) return todo("Google is connected.", "Choose the Merchant Center account for this store.", "Choose an account", true);
  if (!link.claimed_at) return todo("Your Merchant Center account is chosen.", "Let PodStore verify and claim your website.", "Claim your website", true);
  if (!link.data_source) return todo("Your website is claimed.", "Send your products to Google.", "Send products", true);
  return { state: "server", label: "Connected", detail: "Website claimed. Google reads your products every day.", href, linkLabel: "See what Google says" };
}

/** Single-product stores have a feed of their own; the merchant adds it in Merchant Center, so PodStore can't see whether they have. */
function googleStoreCell(where: Where, app: boolean): ChannelCell {
  const href = `/admin/google-merchant?shop=${encodeURIComponent(where.id)}`;
  if (!app) return { state: "off", label: "Set up", action: true, detail: "List this product on Google for free.", next: "Install the Google Merchant Center app.", href, linkLabel: "Install Google Merchant" };
  if (!where.published) return unpublished(where, "Its product feed");
  return { state: "partial", label: "Feed ready", detail: "This store's product feed is ready. PodStore can't see whether Google reads it.", next: "Add the feed in Merchant Center, if you haven't.", href, linkLabel: "Get the feed address" };
}

function pinterestCell(where: Where, app: boolean, account: { status: string } | null, tag: Awaited<ReturnType<typeof pinterestTracking>> extends Map<string, infer T> ? T | undefined : never): ChannelCell {
  const settings = "/admin/pinterest?tab=settings";
  if (!app) return { state: "off", label: "Set up", action: true, detail: "Pins, a product catalogue and ad measurement.", next: "Install the Pinterest app.", href: "/admin/pinterest", linkLabel: "Install Pinterest" };
  const ads = tag?.tagId ? tag.server ? "Ad tag: browser and server purchases." : "Ad tag: from the shopper's browser." : "No ad tag yet; you only need one to measure Pinterest ads.";
  if (!where.published) return unpublished(where, "Pinterest");
  if (account?.status === "reconnect") return { state: "attention", label: "Reconnect", detail: "Pinterest's approval has ended, so Pins can't be published.", next: "Connect Pinterest again.", href: "/admin/pinterest", linkLabel: "Reconnect Pinterest" };
  const done = !!tag?.claimedAt && sameWebsite(tag.claimedAt, where.url), moved = !!tag?.claimedAt && !done;
  const website: WebsiteSetup = { channel: "pinterest", place: where.id, domainFor: where.domainFor, address: where.url, own: where.own, tagged: !!tag?.verifyCode, done, auto: account?.status === "connected", connected: !!account };
  const link = { href: settings, linkLabel: tag?.tagId ? "Ad tag and Save button" : "Add an ad tag" };
  if (moved) return { state: "attention", label: "New address", detail: `Pinterest has ${bare(tag!.claimedAt!)}, but this store is now at ${bare(where.url)}.`, next: "Claim the new address in Pinterest.", ...link, website };
  if (!account) return tag?.tagId || tag?.verifyCode
    ? { state: "partial", label: "Finish setup", detail: ads, next: "Connect your Pinterest account.", href: "/admin/pinterest", linkLabel: "Connect Pinterest", website }
    : { state: "off", label: "Set up", action: true, detail: "Pins, a product catalogue and ad measurement.", next: "Connect your Pinterest account.", href: "/admin/pinterest", linkLabel: "Connect Pinterest", website };
  if (done) return { state: "server", label: "Connected", detail: `Website claimed. ${ads}`, ...link, website };
  return { state: "partial", label: "Finish setup", detail: `${website.tagged ? "Pinterest's tag is on your store." : "Your account is connected."} ${ads}`, next: website.tagged ? "Press Claim in Pinterest." : "Add Pinterest's tag, then claim your website.", ...link, website };
}

function consoleCell(where: Where, row: SearchConsoleSite | undefined, tagged: boolean, auto: boolean): ChannelCell {
  if (!where.published) return unpublished(where, "Search Console");
  const done = !!row?.confirmed_at && sameWebsite(row.website, where.url);
  const website: WebsiteSetup = { channel: "console", place: where.id, domainFor: where.domainFor, address: where.url, own: where.own, tagged, done, auto: auto && where.own, connected: true };
  const base = { href: null, website };
  if (done) return { state: "server", label: "Connected", detail: `You added ${bare(where.url)} on ${DAY.format(new Date(row!.confirmed_at!))}.`, ...base };
  if (row?.confirmed_at) return { state: "attention", label: "New address", detail: `Search Console has ${bare(row.website!)}, but this store is now at ${bare(where.url)}.`, next: "Add the new address in Search Console.", ...base };
  if (tagged) return { state: "partial", label: "Finish setup", detail: "Google's tag is on your store.", next: "Add your address in Search Console.", ...base };
  return { state: "off", label: "Set up", action: true, detail: "See which Google searches bring shoppers to your store. Free.", next: website.auto ? "Let PodStore verify your website." : "Add Google's tag.", ...base };
}

/**
 * Every place a workspace sells, with each channel's status and next step: Google Merchant, Pinterest and Search
 * Console by website, then the TikTok and Meta pixels (per storefront, edited in the drawer, and per single-product
 * store, in its Brand tab).
 */
export async function adsTracking(storeId: string): Promise<{ sites: TrackedSite[]; channels: ChannelSummary[] }> {
  const platform = storeId === STORE_ID;
  const [places, seo, googleApp, pinterestApp] = await Promise.all([
    loadPlaces(storeId),
    appInstalled(storeId, "seo").catch(() => false),
    appInstalled(storeId, "google_merchant").catch(() => false),
    pinterestConfigured() ? appInstalled(storeId, "pinterest").catch(() => false) : false,
  ]);
  const [google, pinterest, pinterestLogin] = await Promise.all([
    googleApp ? googleMerchantLinks(storeId) : { connection: null, links: new Map(), canVerify: false } as Google,
    pinterestApp ? pinterestTracking(storeId) : new Map() as Awaited<ReturnType<typeof pinterestTracking>>,
    pinterestApp ? pinterestAccount(storeId) : null,
  ]);
  const base = getEnv().APP_URL, canVerify = google.canVerify;
  const place = (id: string, published: boolean, host: string | undefined, path: string, editor: string): Where =>
    ({ id, domainFor: path.startsWith("/sites/") ? `storefront:${id}` : id, published, own: !!host, url: host ? `https://${host}` : new URL(path, base).href.replace(/\/$/, ""), editor });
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
    : { state: "off", label: "Set up", action: true, detail: `Measure your ${channel === "tiktok" ? "TikTok" : "Facebook and Instagram"} ads.`, next: `Add your ${channel === "tiktok" ? "TikTok" : "Meta"} pixel ID.`, href: null, edit: { storefrontId, channel, pixelId: null } };

  for (const row of places.storefronts) {
    const pubName = row.pub_name ?? row.site_published?.name ?? null, draftName = row.draft_name ?? row.site_draft?.name ?? null;
    if (pubName === null && draftName === null) continue;
    const published = pubName !== null;
    const name = (pubName ?? draftName ?? "").trim() || "Untitled storefront";
    const where = place(row.id, published, published ? places.domains.find((d) => d.storefront_id === row.id)?.hostname : undefined, `/sites/${row.id}`, `/admin/site/${row.id}`);
    const tagged = !!(places.consoles.get(row.id)?.code || google.links.get(row.id)?.verify_code || (seo && (row.google_code ?? row.site_published?.googleVerification)));
    sites.push({
      id: row.id, name, kind: "storefront", published, url: where.url, code: codeOf(row.id),
      terms: [name, row.id, ...(productNames.get(row.id) ?? [])].join(" ").toLowerCase(),
      channels: {
        tiktok: sitePixel(row.id, "tiktok", row.tiktok_pixel_id ?? null),
        meta: sitePixel(row.id, "meta", row.meta_pixel_id ?? null),
        pinterest: { ...pinterestCell(where, pinterestApp, pinterestLogin, pinterest.get(row.id)), ...claimedAt(pinterest.get(row.id)?.claimedAt) },
        google: { ...googleCell(where, googleApp, google), ...claimedAt(google.links.get(row.id)?.claimed_at ? google.links.get(row.id)!.website : null) },
        console: { ...consoleCell(where, places.consoles.get(row.id), tagged, canVerify), ...claimedAt(places.consoles.get(row.id)?.confirmed_at ? places.consoles.get(row.id)!.website : null) },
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
      : { state: "off", label: "Set up", action: true, detail: `Measure your ${label === "TikTok pixel" ? "TikTok" : "Facebook and Instagram"} ads.`, next: `Add your ${label} ID in the store's Brand tab.`, href: `/admin/products/${product.id}#brand` };
    const where = place(product.id, published, places.domains.find((d) => d.product_id === product.id)?.hostname, storefrontPath({ slug: product.slug, kind: "physical", store_id: storeId }), `/admin/products/${product.id}`);
    const tagged = !!(places.consoles.get(product.id)?.code || (seo && (product.google_code ?? product.page?.googleVerification)));
    sites.push({
      id: product.id, name, kind: "store", published, url: where.url, code: codeOf(product.id),
      terms: [name, product.name, product.id].join(" ").toLowerCase(),
      channels: {
        tiktok: pixel(tiktokId, tiktokServer, "TikTok pixel"),
        meta: pixel(metaId, metaServer, "Meta pixel"),
        pinterest: none("Websites and ad tags on Pinterest are set per storefront. This store's product feed for Pinterest is in the Pinterest app, under Catalogue."),
        google: googleStoreCell(where, googleApp),
        console: { ...consoleCell(where, places.consoles.get(product.id), tagged, canVerify), ...claimedAt(places.consoles.get(product.id)?.confirmed_at ? places.consoles.get(product.id)!.website : null) },
      },
    });
  }

  const summary = (key: ChannelKey): ChannelSummary => {
    const cells = sites.map((s) => s.channels[key]).filter((c) => c.state !== "none");
    return { key, name: CHANNEL_NAMES[key], on: cells.filter((c) => isOn(c.state)).length, of: cells.length, attention: cells.filter((c) => c.state === "attention").length, server: cells.some((c) => c.state === "server") };
  };
  return { sites, channels: TRACKING_KEYS.map(summary) };
}

export type ChannelAlert = { id: string; name: string; channels: { name: string; label: string; next: string }[] };
/** Connections that worked and need another look, by store: after a new domain, or when an approval ended. */
export const channelAlerts = (sites: TrackedSite[]): ChannelAlert[] => sites.flatMap((site) => {
  const channels = TRACKING_KEYS.filter((key) => site.channels[key].state === "attention")
    .map((key) => ({ name: CHANNEL_NAMES[key], label: site.channels[key].label, next: site.channels[key].next ?? "" }));
  return channels.length ? [{ id: site.id, name: site.name, channels }] : [];
});

/** One page of the list: only these rows reach the browser, however many places the workspace has. */
export async function adsTrackingPage(storeId: string, query: TrackingQuery, storeAsked: string | null = null) {
  const { sites, channels } = await adsTracking(storeId);
  // The tab counts follow the other filters, so each tab shows how many matches are waiting in it.
  const matching = filterSites(sites, query, { ignoreTab: true });
  const counts = { all: matching.length, storefronts: matching.filter((s) => s.kind === "storefront").length, stores: matching.filter((s) => s.kind === "store").length };
  const filtered = filterSites(sites, query);
  const { rows, page, pages } = paginate(filtered, query.page, query.size);
  const shown = (site: TrackedSite | undefined) => site ? { ...site, terms: "" } : null;
  return { only: sites.length === 1 ? shown(sites[0]) : null, asked: storeAsked ? shown(sites.find((site) => site.id === storeAsked)) : null,
    rows: rows.map((site) => ({ ...site, terms: "" })), total: filtered.length, everything: sites.length, counts, page, pages, size: query.size, channels, alerts: channelAlerts(sites) };
}
