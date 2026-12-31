import "server-only";
import { after } from "next/server";
import { affiliateFromCookie, findActiveAffiliate } from "./affiliates";
import { arrivalFromCookie, saleSource, type Arrival, type SaleSource } from "./arrival";
import { OWNER_COOKIE, ownerUser } from "./auth";
import { getEnv } from "./env";
import { isOwnDevice } from "./own-visits";
import { creditedLink, linkFromCookie } from "./short-links";
import { getSupabase } from "./supabase";
import { choiceFrom, cookieValue, isBot, mayRemember, mustAsk, siteKey, visitorCookies, type SitePlace } from "./visitor";
import { workspaceForUser } from "./workspace";

// Visits to sales: which visits a store had and how far each got (supabase/migrations/20270105090000_visits.sql).
// A visit is a random id made by the shopper's browser (components/storefront/visit-client.ts) for one store. It is
// never joined to a name, an email or an IP address, and ids are deleted within 7 days; only daily totals stay.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const message = (error: unknown) => (error instanceof Error ? error.message : (error as { message?: string } | null)?.message ?? "").slice(0, 200);

/** Whether this shopper may be remembered in this store: their answer, or, without one, where they are. */
export function remembers(headers: Headers, key: string) {
  return mayRemember(choiceFrom(headers.get("cookie"), key), mustAsk(headers.get("x-vercel-ip-country")));
}

/** Where they came from. A store on its own domain still honours the cookie from before each store had its own. */
function arrivalOf(headers: Headers, key: string, ownDomain: boolean): Arrival | null {
  const cookies = headers.get("cookie");
  return arrivalFromCookie(cookies, visitorCookies(key).arrival) ?? (ownDomain ? arrivalFromCookie(cookies) : null);
}
const onOwnDomain = (req: Request) => (req.headers.get("host") ?? new URL(req.url).host) !== new URL(getEnv().APP_URL).host;

/** The source a visit is credited to, by the same rules as a sale (lib/arrival.ts). A code is only known at checkout. */
export async function visitSource(req: Request, place: SitePlace): Promise<SaleSource> {
  const cookies = req.headers.get("cookie");
  const arrival = arrivalOf(req.headers, siteKey(place), onOwnDomain(req));
  const code = affiliateFromCookie(cookies) ?? (arrival?.source === "affiliate" ? arrival.campaign : null);
  const affiliate = code ? await findActiveAffiliate(code).catch(() => null) : null;
  return saleSource({
    affiliate: affiliate?.store_id === place.storeId ? affiliate.code : null,
    linkSlug: creditedLink(linkFromCookie(cookies), place.storeId),
    discountCode: null, popupCodes: new Set(), arrival, createdAt: new Date().toISOString(),
  }).source;
}

/** A merchant looking at their own store: signed in here, or on a device they opened it from the dashboard with. */
export async function isOwnVisit(req: Request, storeId: string): Promise<"device" | "signed_in" | null> {
  const cookies = req.headers.get("cookie");
  if (isOwnDevice(cookies, storeId)) return "device";
  if (!cookieValue(cookies, OWNER_COOKIE)) return null;
  const user = await ownerUser().catch(() => null);
  const workspace = user ? await workspaceForUser(user.id).catch(() => null) : null;
  return workspace?.storeId === storeId ? "signed_in" : null;
}

export async function recordVisit(place: SitePlace, visit: { id: string; source: SaleSource; viewed: string[]; added: string[] }) {
  const { error } = await getSupabase().rpc("record_visit", {
    p_visit: visit.id, p_store: place.storeId, p_storefront: place.storefrontId, p_source: visit.source, p_viewed: visit.viewed, p_added: visit.added,
  });
  if (error) throw new Error("Visit not recorded", { cause: error });
}
export async function recordPlainArrival(place: SitePlace) {
  const { error } = await getSupabase().rpc("record_plain_arrival", { p_store: place.storeId, p_storefront: place.storefrontId });
  if (error) throw new Error("Arrival not recorded", { cause: error });
}

/** Copies the shopper's arrival onto a new checkout, so its sale is credited. */
async function tagArrival(req: Request, checkoutId: string, key: string) {
  const arrival = arrivalOf(req.headers, key, onOwnDomain(req));
  if (!arrival) return;
  const { error } = await getSupabase().from("checkouts").update({ arrival }).eq("id", checkoutId).is("arrival", null);
  if (error) console.error("Arrival not recorded", message(error));
}

/** Joins a checkout to the visit it came from (record_visit_checkout); its order then marks the visit as paid. */
async function tagVisit(req: Request, checkoutId: string, place: SitePlace, key: string) {
  const id = cookieValue(req.headers.get("cookie"), visitorCookies(key).visit);
  if (!id || !UUID.test(id) || isBot(req.headers.get("user-agent")) || await isOwnVisit(req, place.storeId)) return;
  const { error } = await getSupabase().rpc("record_visit_checkout", {
    p_checkout: checkoutId, p_visit: id, p_store: place.storeId, p_storefront: place.storefrontId, p_source: await visitSource(req, place),
  });
  if (error) console.error("Checkout not joined to its visit", message(error));
}

/** The storefront or stand-alone store a product is sold in. */
async function placeOfProduct(productId: string): Promise<SitePlace | null> {
  const { data } = await getSupabase().from("products").select("store_id, storefront_id").eq("id", productId).maybeSingle();
  const row = data as { store_id: string; storefront_id: string | null } | null;
  return row ? { storeId: row.store_id, storefrontId: row.storefront_id } : null;
}

/**
 * Remembers where a checkout came from: its source at once, since the sale is credited by it, and its visit after
 * the shopper has been sent on to pay. Neither can hold up or stop a sale.
 */
export async function rememberCheckout(req: Request, checkoutId: unknown, where: { productId: string } | { storeId: unknown; storefrontId: unknown }) {
  try {
    if (typeof checkoutId !== "string" || !UUID.test(checkoutId)) return;
    const place = "productId" in where ? await placeOfProduct(where.productId)
      : typeof where.storeId === "string" && UUID.test(where.storeId)
        ? { storeId: where.storeId, storefrontId: typeof where.storefrontId === "string" && UUID.test(where.storefrontId) ? where.storefrontId : null } : null;
    if (!place) return;
    const key = siteKey(place);
    if (!remembers(req.headers, key)) return;
    const join = () => tagVisit(req, checkoutId, place, key).catch((error) => console.error("Checkout not joined to its visit", message(error)));
    try { after(join); } catch { void join(); }
    await tagArrival(req, checkoutId, key);
  } catch (error) {
    console.error("Checkout source not recorded", message(error));
  }
}
