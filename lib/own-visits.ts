import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { getEnv } from "./env";
import { cookieValue, ownVisitCookie } from "./visitor";

// A merchant looking at their own store isn't a visitor. On PodStore's address their sign-in says who they are. A
// store's own domain can't see that sign-in, so opening the store from the dashboard (app/api/admin/open-store)
// carries a signed, short-lived note there, which becomes a marker cookie on that device (proxy.ts).

export const OWN_PARAM = "pod_own";
const LINK_SECONDS = 10 * 60;
const DEVICE_SECONDS = 365 * 86_400;
const TOKEN = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.(\d{10})\.([\w-]{43})$/;

const sign = (use: "link" | "device", storeId: string, expires: string) =>
  createHmac("sha256", getEnv().SUPABASE_SERVICE_ROLE_KEY).update(`own-visit:${use}:${storeId}:${expires}`).digest("base64url");
function token(use: "link" | "device", storeId: string, seconds: number) {
  const expires = String(Math.floor(Date.now() / 1000) + seconds);
  return `${storeId}.${expires}.${sign(use, storeId, expires)}`;
}
/** The workspace a token was made for, or null when it is altered, expired or for another use. */
function read(use: "link" | "device", value: string | null | undefined) {
  const parts = TOKEN.exec(value ?? "");
  if (!parts || Number(parts[2]) * 1000 < Date.now()) return null;
  const expected = Buffer.from(sign(use, parts[1], parts[2])), given = Buffer.from(parts[3]);
  return expected.length === given.length && timingSafeEqual(expected, given) ? parts[1] : null;
}

/** For the address of a store opened from the dashboard. Works for ten minutes. */
export const ownVisitLink = (storeId: string) => token("link", storeId, LINK_SECONDS);

export function ownDeviceCookie(storeId: string, secure: boolean) {
  return { name: ownVisitCookie(storeId), value: token("device", storeId, DEVICE_SECONDS), httpOnly: true, secure, sameSite: "lax" as const, path: "/", maxAge: DEVICE_SECONDS };
}
/** The marker cookie a store's link asks for, or null when the link's note isn't genuine. */
export function ownDeviceFromLink(value: string | null, secure: boolean) {
  const storeId = read("link", value);
  return storeId ? ownDeviceCookie(storeId, secure) : null;
}
export const isOwnDevice = (cookieHeader: string | null, storeId: string) => read("device", cookieValue(cookieHeader, ownVisitCookie(storeId))) === storeId;
