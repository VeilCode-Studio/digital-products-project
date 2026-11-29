import "server-only";
import type Stripe from "stripe";
import { getStripe } from "./stripe";
import { HttpError } from "./http";

export const ACCOUNT_V2_INCLUDE: Stripe.V2.Core.AccountRetrieveParams.Include[] = ["configuration.merchant", "defaults", "identity", "requirements"];
export async function retrieveMerchantAccount(accountId: string) {
  return getStripe().v2.core.accounts.retrieve(accountId, { include: ACCOUNT_V2_INCLUDE });
}
export function assertMerchantAccount(account: Stripe.V2.Core.Account, storeId: string, livemode: boolean) {
  const responsibilities = account.defaults?.responsibilities;
  if (account.livemode !== livemode || account.metadata?.app !== "veilcode-store" || account.metadata?.store_id !== storeId ||
      account.dashboard !== "full" || responsibilities?.fees_collector !== "stripe" ||
      responsibilities?.losses_collector !== "stripe" || responsibilities?.requirements_collector !== "stripe") {
    throw new HttpError(409, "This Stripe account does not match this store's payment setup.");
  }
}
export function merchantAccountStatus(account: Stripe.V2.Core.Account) {
  const capabilities = account.configuration?.merchant?.capabilities;
  const charges = !account.closed && capabilities?.card_payments?.status === "active";
  const payouts = !account.closed && capabilities?.stripe_balance?.payouts?.status === "active";
  return {
    status: account.closed ? "disconnected" as const : charges && payouts ? "connected" as const : "restricted" as const,
    charges_enabled: charges, payouts_enabled: payouts, country: account.identity?.country?.toUpperCase() ?? null,
    requirements: (account.requirements?.entries ?? []).filter(entry => entry.awaiting_action_from === "user" &&
      ["currently_due", "past_due"].includes(entry.minimum_deadline.status)).map(entry => entry.description).slice(0, 100),
    updated_at: new Date().toISOString(),
  };
}
/** Never log tokens, Account Link URLs, request bodies, or provider messages with personal data. */
export function logStripeFailure(stage: string, error: unknown) {
  const failure = error as { type?: unknown; code?: unknown; statusCode?: unknown; requestId?: unknown } | null;
  const safe = (value: unknown) => typeof value === "string" && /^[a-zA-Z0-9_.-]{1,100}$/.test(value) ? value : undefined;
  console.error("Stripe Connect operation failed", { stage, type: safe(failure?.type), code: safe(failure?.code),
    status: typeof failure?.statusCode === "number" ? failure.statusCode : undefined, requestId: safe(failure?.requestId) });
}
