import { NextResponse } from "next/server";
import { domainProduct, shopperOrigin } from "@/lib/domains";
import { getEnv } from "@/lib/env";
import { apiError, HttpError, jsonObject } from "@/lib/http";
import { ownDeviceCookie } from "@/lib/own-visits";
import { enforceScopedRateLimit } from "@/lib/rate-limit";
import { siteDomain } from "@/lib/site-domains";
import { isBot, mayRemember, choiceFrom, mustAsk, siteKey, type SitePlace } from "@/lib/visitor";
import { isOwnVisit, recordPlainArrival, recordVisit, visitSource } from "@/lib/visits";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const products = (value: unknown) => Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === "string" && /^[\w-]{1,100}$/.test(id)))].slice(0, 40) : [];

/** A store's own domain only counts visits to that store. */
async function onItsAddress(req: Request, place: SitePlace) {
  const url = new URL(req.url);
  if (req.headers.get("origin") === new URL(getEnv().APP_URL).origin) return true;
  const whole = await siteDomain(url.hostname);
  if (whole) return whole.storeId === place.storeId && whole.storefrontId === place.storefrontId;
  const product = await domainProduct(url.hostname);
  return !!product && product.store_id === place.storeId && product.storefront_id === place.storefrontId;
}

/**
 * Counts a visit (components/storefront/visit-client.ts): the id, what it looked at and added. `plain` is one arrival
 * of a UK or EU visitor who hasn't agreed: a number for the day, with nothing about them.
 */
export async function POST(req: Request) {
  const done = () => new NextResponse(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  try {
    await shopperOrigin(req);
    const body = await jsonObject(req, 8000);
    if (typeof body.storeId !== "string" || !UUID.test(body.storeId) || (body.storefrontId != null && (typeof body.storefrontId !== "string" || !UUID.test(body.storefrontId)))) throw new HttpError(400, "Invalid visit.");
    const place: SitePlace = { storeId: body.storeId, storefrontId: (body.storefrontId as string | null) ?? null };
    if (isBot(req.headers.get("user-agent"))) return done();
    if (!(await onItsAddress(req, place))) throw new HttpError(403, "This visit belongs to another store.");
    const choice = choiceFrom(req.headers.get("cookie"), siteKey(place)), ask = mustAsk(req.headers.get("x-vercel-ip-country"));
    const own = await isOwnVisit(req, place.storeId);
    if (own) {
      const response = done();
      // Remembered on this device, so a visit after signing out isn't counted either.
      if (own === "signed_in") response.cookies.set(ownDeviceCookie(place.storeId, new URL(getEnv().APP_URL).protocol === "https:"));
      return response;
    }
    // Per store, never per address: a visitor's IP address plays no part in counting.
    if (body.plain === true) {
      if (!ask || choice === "yes") return done();
      await enforceScopedRateLimit("visits", place.storeId);
      await recordPlainArrival(place);
      return done();
    }
    if (typeof body.visit !== "string" || !UUID.test(body.visit)) throw new HttpError(400, "Invalid visit.");
    if (!mayRemember(choice, ask)) return done();
    await enforceScopedRateLimit("visits", place.storeId);
    await recordVisit(place, { id: body.visit, source: await visitSource(req, place), viewed: products(body.viewed), added: products(body.added) });
    return done();
  } catch (error) { return apiError(error); }
}
