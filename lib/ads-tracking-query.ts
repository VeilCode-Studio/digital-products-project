import type { ChannelKey, TrackedSite } from "./ads-tracking";

// What the Channels list is showing, held in the URL so a page, filter or search can be shared and survives a refresh.
// Client-safe: the server filters with it and the page builds its links with it.

export const TRACKING_KEYS: ChannelKey[] = ["google", "pinterest", "console", "tiktok", "meta"];
export const CHANNEL_NAMES: Record<ChannelKey, string> = { google: "Google Merchant", pinterest: "Pinterest", console: "Search Console", tiktok: "TikTok pixel", meta: "Meta pixel" };
export const PAGE_SIZES = [5, 10, 25, 50] as const;
export const DEFAULT_PAGE_SIZE = 10;

export type TrackingTab = "all" | "storefronts" | "stores";
export type TrackingQuery = {
  tab: TrackingTab; q: string;
  platform: "all" | ChannelKey; setup: "all" | "on" | "off" | "attention"; pub: "all" | "published" | "draft";
  page: number; size: number;
};
type Params = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => Array.isArray(value) ? value[0] : value;

export function parseTrackingQuery(params: Params): TrackingQuery {
  const pick = <T extends string>(value: string | undefined, allowed: readonly T[], fallback: T): T => allowed.includes(value as T) ? value as T : fallback;
  const size = Number(one(params.size)), page = Math.floor(Number(one(params.page)));
  return {
    tab: pick(one(params.tab), ["all", "storefronts", "stores"], "all"),
    q: (one(params.q) ?? "").trim().slice(0, 80),
    platform: pick(one(params.platform), ["all", ...TRACKING_KEYS], "all"),
    setup: pick(one(params.setup), ["all", "on", "off", "attention"], "all"),
    pub: pick(one(params.pub), ["all", "published", "draft"], "all"),
    page: Number.isFinite(page) && page > 1 ? page : 1,
    size: (PAGE_SIZES as readonly number[]).includes(size) ? size : DEFAULT_PAGE_SIZE,
  };
}

/** The address for a query: defaults are left out, so the plain page keeps a plain URL. */
export function trackingHref(path: string, query: TrackingQuery) {
  const params = new URLSearchParams();
  if (query.tab !== "all") params.set("tab", query.tab);
  if (query.q) params.set("q", query.q);
  if (query.platform !== "all") params.set("platform", query.platform);
  if (query.setup !== "all") params.set("setup", query.setup);
  if (query.pub !== "all") params.set("pub", query.pub);
  if (query.size !== DEFAULT_PAGE_SIZE) params.set("size", String(query.size));
  if (query.page > 1) params.set("page", String(query.page));
  const text = params.toString();
  return text ? `${path}?${text}` : path;
}

export const hasFilters = (query: TrackingQuery) => !!(query.q || query.platform !== "all" || query.setup !== "all" || query.pub !== "all");

export const isOn = (state: string) => state === "server" || state === "browser";

/**
 * Search matches a name, a product name or an ID (with or without the leading #). A chosen platform keeps the places
 * it applies to; "set up" then means that platform is on. With no platform chosen, "set up" means every channel that
 * applies is on, and "not set up" means at least one is missing.
 */
export function filterSites(sites: TrackedSite[], query: TrackingQuery, options: { ignoreTab?: boolean } = {}) {
  const q = query.q.toLowerCase().replace(/^#/, "");
  return sites.filter((site) => {
    if (!options.ignoreTab && query.tab !== "all" && (query.tab === "storefronts") !== (site.kind === "storefront")) return false;
    if (query.pub !== "all" && site.published !== (query.pub === "published")) return false;
    if (q && !site.terms.includes(q)) return false;
    const cells = TRACKING_KEYS.map((key) => site.channels[key]).filter((cell) => cell.state !== "none");
    if (query.platform !== "all") {
      const cell = site.channels[query.platform];
      if (cell.state === "none") return false;
      if (query.setup === "attention") return cell.state === "attention";
      return query.setup === "all" || isOn(cell.state) === (query.setup === "on");
    }
    if (query.setup === "attention") return cells.some((cell) => cell.state === "attention");
    if (query.setup === "on") return cells.length > 0 && cells.every((cell) => isOn(cell.state));
    if (query.setup === "off") return cells.some((cell) => !isOn(cell.state));
    return true;
  });
}

export function paginate<T>(items: T[], page: number, size: number) {
  const pages = Math.max(1, Math.ceil(items.length / size)), at = Math.min(Math.max(1, page), pages);
  return { rows: items.slice((at - 1) * size, at * size), page: at, pages };
}
