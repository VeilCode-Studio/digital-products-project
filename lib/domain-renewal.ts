import "server-only";
import { HttpError } from "./http";
import { getStripe } from "./stripe";
import { getSupabase } from "./supabase";
import { assertDomainName } from "./domains";
import { renewalCost } from "./domain-provider";
import { sellingPrice } from "./domain-price";
import { requireDomainSales } from "./domain-sales";
import { currentExpiry, ownedRegistration } from "./domain-expiry";
import { openDomainCheckout } from "./domain-purchase-checkout";
import { ownedDomainPurchase, saveReviewedDomainPurchase, type DomainPurchaseContext } from "./domain-purchase-journal";
import { purchaseTarget } from "./domain-purchase.types";
import { addYears, canRenew, daysLeft, fullDay, RENEW_EARLY, DAY, type RenewalQuote } from "./domain-renewal-rules";

/** The domain, the registrar's price and its dates, all asked again now. Only for a domain this workspace registered here. */
async function review(input: unknown, context: DomainPurchaseContext) {
  const hostname = assertDomainName(input), owned = await ownedRegistration(hostname, context);
  if (!owned) throw new HttpError(404, "This domain wasn't bought through PodStore. Renew it with the company you bought it from.");
  const [{ expires, gone, sure }, cost] = await Promise.all([currentExpiry(owned), renewalCost(hostname)]);
  if (gone) throw new HttpError(409, "This domain is no longer registered through PodStore.");
  if (!sure || !cost) throw new HttpError(503, "The renewal price or expiry date couldn't be checked. Please try again shortly.");
  if (!canRenew(expires)) throw new HttpError(409, daysLeft(expires) > 0
    ? `This domain is paid until ${fullDay(expires)}. You can renew it from ${fullDay(new Date(Date.parse(expires) - RENEW_EARLY * DAY).toISOString())}.`
    : "This domain expired too long ago to renew here. Contact PodStore support.");
  return { owned, expires, cost, quote: { domain: hostname, expires, until: addYears(expires, cost.years), years: cost.years, price: sellingPrice(cost.price) } satisfies RenewalQuote };
}
export const domainRenewalQuote = async (hostname: unknown, context: DomainPurchaseContext) => (await review(hostname, context)).quote;

/** Starts paying for a renewal. It then goes the same way as a purchase (lib/domain-purchase-fulfillment.ts). */
export async function startDomainRenewal(input: Record<string, unknown>, context: DomainPurchaseContext) {
  await requireDomainSales();
  if (input.acceptTerms !== true) throw new HttpError(400, "Accept the payment terms before continuing.");
  if (typeof input.requestId !== "string") throw new HttpError(400, "Start a new renewal.");
  const existing = await ownedDomainPurchase(input.requestId, context);
  if (existing?.stripe_session_id) return reopen(existing.id, existing.stripe_session_id);
  const { owned, expires, cost, quote } = await review(input.hostname, context);
  // One that was started and never paid is picked up again, not refused as already under way.
  const { data: open } = await getSupabase().from("domain_purchases").select("id,stripe_session_id,amount").eq("store_id", context.storeId).eq("owner_user_id", context.ownerId).eq("origin", context.origin).eq("livemode", context.livemode)
    .eq("kind", "renewal").eq("hostname", quote.domain).eq("status", "checkout_pending").limit(1).maybeSingle();
  if (open?.stripe_session_id) return reopen(open.id, open.stripe_session_id);
  if (quote.price !== input.expectedPrice || quote.years !== input.expectedYears || quote.expires !== input.expectedExpiry)
    throw new HttpError(409, "The renewal price or date changed. Check the new details and try again.");
  const amount = Math.round(quote.price * 100);
  const purchase = await saveReviewedDomainPurchase({
    id: input.requestId, productId: purchaseTarget(owned), hostname: quote.domain, amount, registrarAmount: Math.round(cost.price * 100), renewalAmount: amount, years: quote.years,
    autoRenew: false, contact: null, renewsFrom: expires, simulationScenario: context.livemode ? null : input.simulationScenario === "failure" ? "failure" : input.simulationScenario === "uncertain" ? "uncertain" : "success",
  }, context);
  const { data } = await getSupabase().auth.admin.getUserById(context.ownerId);
  return openDomainCheckout(purchase, data.user?.email);
}
async function reopen(purchaseId: string, sessionId: string) {
  const session = await getStripe().checkout.sessions.retrieve(sessionId, {}, { timeout: 12000, maxNetworkRetries: 0 })
    .catch(() => { throw new HttpError(503, "Checkout could not be confirmed. Check this renewal before trying again."); });
  return { url: session.status === "open" ? session.url : null, purchaseId };
}
