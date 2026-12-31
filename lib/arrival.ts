// Where a shopper arrived from, kept first-party so sales can be credited to their source (Analytics).
// The storefront records it in that store's own cookie when someone lands from a link, an ad or another site
// (components/storefront/visit-client.ts); checkout copies it onto the checkout (checkouts.arrival).
// Nothing personal is stored: link tags, which ad network's click it was, and the referring site's host.

/** The one cookie every store shared until 2027. Each store now has its own (lib/visitor.ts). */
export const ARRIVAL_COOKIE = "pod_arrival";
export const ARRIVAL_MAX_AGE = 30 * 24 * 60 * 60;
/** The day sources started being recorded: older orders show as "Before source tracking". */
export const ARRIVAL_TRACKING_SINCE = "2026-12-20T00:00:00Z";

export type AdClick = "tiktok" | "meta" | "pinterest" | "google";
export type Arrival = {
  source: string | null; medium: string | null; campaign: string | null; content: string | null;
  /** The referring site's host, when it isn't the store itself. */
  referrer: string | null;
  /** Which ad network's click id was on the landing link. */
  click: AdClick | null;
  at: string;
};

const clean = (value: string | null | undefined, max = 80) => {
  const text = value?.trim().toLowerCase().replace(/[^a-z0-9 ._~:/-]/g, "").slice(0, max);
  return text ? text : null;
};

/** What to remember from a landing page, or null when the visit came from nowhere worth crediting. */
export function arrivalFrom(search: string, referrer: string, ownHost: string, now = new Date()): Arrival | null {
  const params = new URLSearchParams(search);
  const click: AdClick | null = params.get("ttclid") ? "tiktok" : params.get("fbclid") ? "meta" : params.get("epik") ? "pinterest"
    : params.get("gclid") || params.get("gbraid") || params.get("wbraid") ? "google" : null;
  let host: string | null = null;
  try { host = referrer ? new URL(referrer).hostname.replace(/^www\./, "").toLowerCase() : null; } catch { host = null; }
  if (host && (host === ownHost.replace(/^www\./, "").toLowerCase() || host.endsWith(".stripe.com") || host === "checkout.stripe.com")) host = null;
  const arrival: Arrival = {
    source: clean(params.get("utm_source")), medium: clean(params.get("utm_medium")), campaign: clean(params.get("utm_campaign")),
    content: clean(params.get("utm_content")), referrer: clean(host, 120), click, at: now.toISOString(),
  };
  return arrival.source || arrival.medium || arrival.campaign || arrival.referrer || arrival.click ? arrival : null;
}

/** The arrival a request carries, checked field by field (it comes from the browser). */
export function arrivalFromCookie(header: string | null, name = ARRIVAL_COOKIE): Arrival | null {
  const match = header?.match(new RegExp(`(?:^|;\\s*)${name}=([^;]{1,1200})`));
  if (!match) return null;
  try { return parseArrival(JSON.parse(decodeURIComponent(match[1]))); } catch { return null; }
}

/** The same arrival again (a reload, the same link twice), rather than a new one. */
export const sameArrival = (a: Arrival | null, b: Arrival | null) => !!a && !!b
  && (["source", "medium", "campaign", "content", "referrer", "click"] as const).every((field) => a[field] === b[field]);

export function parseArrival(raw: unknown): Arrival | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const str = (v: unknown, max = 80) => (typeof v === "string" ? clean(v, max) : null);
  const click = (["tiktok", "meta", "pinterest", "google"] as const).find((c) => c === r.click) ?? null;
  const at = typeof r.at === "string" && !Number.isNaN(Date.parse(r.at)) ? new Date(r.at).toISOString() : new Date().toISOString();
  const arrival: Arrival = { source: str(r.source), medium: str(r.medium), campaign: str(r.campaign), content: str(r.content), referrer: str(r.referrer, 120), click, at };
  return arrival.source || arrival.medium || arrival.campaign || arrival.referrer || arrival.click ? arrival : null;
}

export type SaleSource = "affiliate" | "popup" | "email" | "short_link" | "pinterest" | "tiktok" | "meta" | "google" | "other_site" | "discount" | "direct" | "untracked";
export const SALE_SOURCE_LABELS: Record<SaleSource, string> = {
  affiliate: "Affiliates", popup: "Pop-ups", email: "Email campaigns", short_link: "Short links", pinterest: "Pinterest", tiktok: "TikTok",
  meta: "Facebook & Instagram", google: "Google", other_site: "Other websites", discount: "Discount codes", direct: "Direct or unknown", untracked: "Before source tracking",
};

const NETWORK_HOSTS: [AdClick, RegExp][] = [
  ["pinterest", /(^|\.)pinterest\.[a-z.]+$|^pin\.it$/],
  ["tiktok", /(^|\.)tiktok\.com$/],
  ["meta", /(^|\.)(facebook\.com|instagram\.com|fb\.me|fb\.com|messenger\.com|threads\.net)$/],
  ["google", /(^|\.)google\.[a-z.]+$|(^|\.)youtube\.com$/],
];
const NETWORK_SOURCES: [AdClick, RegExp][] = [
  ["pinterest", /^(pinterest|pin)$/], ["tiktok", /^(tiktok|tt)$/], ["meta", /^(facebook|fb|instagram|ig|meta|threads)$/], ["google", /^(google|youtube|yt)$/],
];

/**
 * The one source an order is credited to, most specific first: an affiliate's link, a pop-up's code, an email
 * campaign, a short link, an ad network (click id, tag, or referring site), another site, any other discount code.
 */
export function saleSource(input: { affiliate: string | null; linkSlug: string | null; discountCode: string | null; popupCodes: Set<string>; arrival: Arrival | null; createdAt: string }): { source: SaleSource; detail: string | null } {
  const { arrival } = input;
  if (input.affiliate) return { source: "affiliate", detail: input.affiliate };
  const code = input.discountCode?.toUpperCase() ?? null;
  if (code && input.popupCodes.has(code)) return { source: "popup", detail: code };
  if (input.linkSlug) return { source: "short_link", detail: input.linkSlug };
  if (arrival) {
    if (arrival.medium === "email" || arrival.source === "email" || arrival.source === "newsletter") return { source: "email", detail: arrival.campaign };
    if (arrival.campaign === "short-link") return { source: "short_link", detail: arrival.content ?? arrival.source };
    const network = arrival.click
      ?? NETWORK_SOURCES.find(([, re]) => arrival.source && re.test(arrival.source))?.[0]
      ?? NETWORK_HOSTS.find(([, re]) => arrival.referrer && re.test(arrival.referrer))?.[0];
    if (network) return { source: network, detail: arrival.campaign ?? (arrival.click ? "Ad click" : null) };
    if (arrival.referrer || arrival.source) return { source: "other_site", detail: arrival.referrer ?? arrival.source };
  }
  if (code) return { source: "discount", detail: code };
  return Date.parse(input.createdAt) < Date.parse(ARRIVAL_TRACKING_SINCE) ? { source: "untracked", detail: null } : { source: "direct", detail: null };
}
