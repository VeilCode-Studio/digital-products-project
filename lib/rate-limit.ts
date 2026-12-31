import "server-only";
import { createHash } from "node:crypto";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";

// Per-IP request limits for public endpoints that create Stripe sessions or database records. This is a
// backstop behind the Vercel firewall: counts live in rate_limits, keyed by a hash of the route and the
// caller's address. If the count can't be read, the request goes ahead, so a database hiccup never
// blocks a sale.

export const LIMITS = {
  checkout: { limit: 20, windowSeconds: 600 },
  shipping: { limit: 90, windowSeconds: 600 },
  "bag-offer": { limit: 60, windowSeconds: 600 },
  "bag-code": { limit: 60, windowSeconds: 600 },
  "oauth-register": { limit: 10, windowSeconds: 3600 },
  "stock-alert": { limit: 10, windowSeconds: 600 },
  "popup-signup": { limit: 10, windowSeconds: 600 },
  "popup-track": { limit: 120, windowSeconds: 600 },
  // Per store, not per visitor (app/api/visit): far above a busy store, it only stops a runaway script.
  visits: { limit: 6000, windowSeconds: 600 },
  "printful-mockups": { limit: 10, windowSeconds: 60 },
  "printful-artwork": { limit: 30, windowSeconds: 60 },
  "printful-queue": { limit: 30, windowSeconds: 60 },
  "printful-drafts": { limit: 30, windowSeconds: 60 },
  "supplier-lookup": { limit: 60, windowSeconds: 60 },
  "pinterest-research": { limit: 40, windowSeconds: 60 },
  "google-merchant": { limit: 60, windowSeconds: 60 },
  "pinterest-publish": { limit: 20, windowSeconds: 60 },
  "email-test": { limit: 20, windowSeconds: 3600 },
  // Per workspace, and far above what a team writing at full speed uses: these stop a runaway tab.
  "email-save": { limit: 120, windowSeconds: 60 },
  "email-preview": { limit: 240, windowSeconds: 60 },
} as const;
export type LimitName = keyof typeof LIMITS;

/** The caller's address as Vercel reports it; the first forwarded address is the client. */
export function clientAddress(req: Request) {
  const forwarded = req.headers.get("x-vercel-forwarded-for") ?? req.headers.get("x-forwarded-for") ?? req.headers.get("x-real-ip") ?? "";
  return forwarded.split(",")[0]?.trim().slice(0, 64) || "unknown";
}

export const limitKey = (name: LimitName, address: string) =>
  `${name}:${createHash("sha256").update(`${name}\n${address}`).digest("hex")}`;

/** Throws 429 once this caller has used up the limit for this kind of request. */
export async function enforceRateLimit(req: Request, name: LimitName) {
  return enforceScopedRateLimit(name, clientAddress(req));
}

/** Also used by authenticated tools, with a server-derived workspace key. */
export async function enforceScopedRateLimit(name: LimitName, key: string) {
  const { limit, windowSeconds } = LIMITS[name];
  const { data, error } = await getSupabase().rpc("hit_rate_limit", {
    p_key: limitKey(name, key),
    p_limit: limit,
    p_window_seconds: windowSeconds,
  });
  if (error) {
    console.error("Rate limit unavailable", error.message?.slice(0, 200) ?? "");
    return;
  }
  if (data === false)
    throw new HttpError(429, "Too many attempts. Wait and try again.", {
      error_code: "PODSTORE_RATE_LIMITED", retryable: true, retry_after_seconds: windowSeconds,
    });
}
