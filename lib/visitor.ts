// What a store may remember about a visitor, shared by the server and the browser: the names of a store's own
// cookies, the visitor's choice, and who has to be asked first. Every cookie belongs to one store: on PodStore's
// address all stores share a host, so a name without the store in it would mix one merchant's visitors with another's.

export type SitePlace = { storeId: string; storefrontId: string | null };
export type VisitorChoice = "yes" | "no";

/** The store a cookie belongs to: its storefront, or the workspace for pages outside one. */
export const siteKey = ({ storeId, storefrontId }: SitePlace) => (storefrontId ?? storeId).slice(0, 8).toLowerCase();
export const visitorCookies = (key: string) => ({
  /** Where the visitor came from (lib/arrival.ts), 30 days. */
  arrival: `pod_arrival_${key}`,
  /** A random id for this visit, gone after 30 quiet minutes. */
  visit: `pod_visit_${key}`,
  /** Their answer to "is it OK to count your visit?", a year. */
  choice: `pod_privacy_${key}`,
});
/** Marks a merchant's own device, for one workspace (lib/own-visits.ts). */
export const ownVisitCookie = (storeId: string) => `pod_own_${storeId.slice(0, 8).toLowerCase()}`;

export const VISIT_MINUTES = 30;
export const CHOICE_MAX_AGE = 365 * 24 * 60 * 60;
/** Set by the older "Don't share my information for ads" button. It still counts as a no. */
export const LEGACY_OPT_OUT = "st_ads_optout";
/** The browser event a visitor's answer is announced with; ad pixels wait for it (lib/tiktok-pixel.ts). */
export const PRIVACY_EVENT = "pod:privacy";

export function cookieValue(header: string | null | undefined, name: string): string | null {
  const part = header?.split(/;\s*/).find((entry) => entry.startsWith(`${name}=`));
  if (!part) return null;
  try { return decodeURIComponent(part.slice(name.length + 1)); } catch { return null; }
}

export function choiceFrom(cookieHeader: string | null | undefined, key: string): VisitorChoice | null {
  const own = cookieValue(cookieHeader, visitorCookies(key).choice);
  if (own === "yes" || own === "no") return own;
  return cookieValue(cookieHeader, LEGACY_OPT_OUT) === "1" ? "no" : null;
}

/** One answer for a privacy page that covers two stores: a no to either counts as no. */
export const joinChoices = (a: VisitorChoice | null, b: VisitorChoice | null): VisitorChoice | null => a === "no" || b === "no" ? "no" : a ?? b;

// The UK, the EU and the rest of the EEA, with the EU's outermost regions, which have country codes of their own.
const ASK = new Set(("GB AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO "
  + "AX GF GP MF MQ RE YT").split(" "));
/** Whether to ask before remembering anything. A visitor whose country isn't known is asked. */
export function mustAsk(country: string | null | undefined) {
  const code = country?.toUpperCase() ?? "";
  return !/^[A-Z]{2}$/.test(code) || code === "XX" || ASK.has(code);
}

/** Whether this visit may be remembered: they agreed, or they're somewhere we don't have to ask and haven't said no. */
export const mayRemember = (choice: VisitorChoice | null, ask: boolean) => choice === "yes" || (choice === null && !ask);

/** Crawlers, link previews and scripts, by the name they give. They never count as visitors. */
export const isBot = (agent: string | null | undefined) =>
  !agent || /bot|crawl|spider|preview|facebookexternalhit|facebookcatalog|slurp|headless|lighthouse|pagespeed|pingdom|monitor|curl|wget|python|httpclient|axios|node-fetch|okhttp|go-http|embedly|whatsapp\/|skypeuri|bingpreview|vercel-screenshot/i.test(agent);
