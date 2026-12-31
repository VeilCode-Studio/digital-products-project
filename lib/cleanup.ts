import "server-only";
import { getSupabase } from "./supabase";

// Daily tidy-up (app/api/cron/daily) for rows that public endpoints create and that otherwise only grow.

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

export async function cleanupStaleRecords() {
  const db = getSupabase();
  const result = { rateLimits: 0, giftCardReservations: 0, oauthClients: 0 };

  // Request counts older than any limit window (lib/rate-limit.ts).
  const limits = await db.from("rate_limits").delete({ count: "exact" }).lt("window_start", ago(1));
  if (limits.error) throw new Error("Rate limit cleanup failed");
  result.rateLimits = limits.count ?? 0;

  // Gift cards reserved for a checkout that was never paid. Stripe Checkout sessions expire within a
  // day, so a reservation two days old can no longer be paid for. Paid, issued and owner cards are
  // never pending, so they're never touched.
  const cards = await db.from("gift_cards").delete({ count: "exact" }).eq("status", "pending").lt("created_at", ago(2));
  if (cards.error) throw new Error("Gift card cleanup failed");
  result.giftCardReservations = cards.count ?? 0;

  // Apps that registered for assistant sign-in a month ago and never connected to a workspace.
  // A client with any connection, even a revoked one, is kept.
  const old = await db.from("mcp_clients").select("client_id").lt("created_at", ago(30)).limit(500);
  if (old.error) throw new Error("OAuth client cleanup failed");
  const ids = (old.data ?? []).map((row) => row.client_id);
  if (ids.length) {
    const used = await db.from("mcp_connections").select("client_id").in("client_id", ids);
    if (used.error) throw new Error("OAuth client cleanup failed");
    const keep = new Set((used.data ?? []).map((row) => row.client_id));
    const unused = ids.filter((id) => !keep.has(id));
    if (unused.length) {
      const removed = await db.from("mcp_clients").delete({ count: "exact" }).in("client_id", unused);
      if (removed.error) throw new Error("OAuth client cleanup failed");
      result.oauthClients = removed.count ?? 0;
    }
  }
  return result;
}

/**
 * Visit ids, with what each looked at and the checkout it led to (lib/visits.ts). The privacy pages promise they're
 * gone within 7 days. This runs once a day, so they go after 5: a run that fails still leaves another in time. The
 * daily totals hold no ids and stay.
 */
export async function forgetVisits() {
  const { error, count } = await getSupabase().from("store_visits").delete({ count: "exact" }).lt("created_at", ago(5));
  if (error) throw new Error("Visit cleanup failed");
  return { forgotten: count ?? 0 };
}
