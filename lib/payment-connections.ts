import "server-only";
import type Stripe from "stripe";
import { getEnv } from "./env";
import { getSupabase } from "./supabase";
import { STORE_ID } from "./store-config";
import { HttpError } from "./http";
import type { PaymentConnection, StripePaymentContext } from "./payment.types";
import { getStripe } from "./stripe";
import { retrieveMerchantAccount, assertMerchantAccount, merchantAccountStatus, logStripeFailure } from "./stripe-account-v2";

export const connectEnabled = () => process.env.STRIPE_CONNECT_ENABLED === "true";
export const stripeLivemode = () => /^(sk|rk)_live_/.test(getEnv().STRIPE_SECRET_KEY);
export function connectConfigured() {
  return /^whsec_[A-Za-z0-9_]+$/.test(process.env.STRIPE_CONNECT_WEBHOOK_SECRET?.trim() ?? "") &&
    /^whsec_[A-Za-z0-9_]+$/.test(process.env.STRIPE_CONNECT_V2_WEBHOOK_SECRET?.trim() ?? "");
}
/** Stripe's public Connect client ID (ca_…). Without it the "link an existing account" option stays hidden. */
// Live mode also needs STRIPE_CONNECT_OAUTH_LIVE=true, set once the live client ID and redirect URI are registered in Stripe.
export const oauthClientId = () => { if (stripeLivemode() && process.env.STRIPE_CONNECT_OAUTH_LIVE !== "true") return null; const id = process.env.STRIPE_CONNECT_CLIENT_ID?.trim() ?? ""; return /^ca_[A-Za-z0-9]{16,}$/.test(id) ? id : null; };
export const oauthAvailable = () => connectEnabled() && connectConfigured() && oauthClientId() !== null;
export async function assertStoreOwner(userId: string, storeId = STORE_ID) {
  const { data, error } = await getSupabase().from("stores").select("owner_user_id").eq("id", storeId).single();
  if (error || !data || data.owner_user_id !== userId) throw new HttpError(403, "You cannot manage payments for this store.");
}
export async function currentStripeConnection(storeId = STORE_ID) {
  const { data, error } = await getSupabase().from("payment_connections").select("*")
    .eq("store_id", storeId).eq("provider", "stripe").eq("livemode", stripeLivemode()).eq("is_current", true).maybeSingle();
  if (error) throw new HttpError(503, "Payment settings are temporarily unavailable.");
  return data?.integration === "oauth" ? { ...data, status: "restricted" as const, charges_enabled: false, payouts_enabled: false } : data;
}
export async function stripeOnboardingCountry(storeId: string) {
  const { data, error } = await getSupabase().from("stripe_onboarding_accounts").select("country")
    .eq("store_id", storeId).eq("livemode", stripeLivemode()).maybeSingle();
  if (error) throw new HttpError(503, "Payment settings are temporarily unavailable.");
  return data?.country as string | undefined;
}
export function stripeOptions(context: StripePaymentContext) {
  return context.accountId ? { stripeAccount: context.accountId } : {};
}
export function contextFromConnection(connection: PaymentConnection): StripePaymentContext {
  return { provider: "stripe", storeId: connection.store_id, livemode: connection.livemode, connectionId: connection.id, accountId: connection.external_account_id };
}
export function accountStatus(account: Stripe.Account) {
  const ready = account.charges_enabled && account.payouts_enabled && account.capabilities?.card_payments === "active";
  return {
    status: ready ? "connected" as const : "restricted" as const,
    charges_enabled: !!account.charges_enabled && account.capabilities?.card_payments === "active",
    payouts_enabled: !!account.payouts_enabled, country: account.country ?? null,
    requirements: account.requirements?.currently_due ?? [], updated_at: new Date().toISOString(),
  };
}
export async function refreshConnection(connection: PaymentConnection) {
  if (connection.status === "disconnected") return connection;
  // Fetch fresh state before accepting payments. Outages never select another account.
  if (connection.integration === "oauth") throw new HttpError(503, "Reconnect Stripe to finish the updated payment setup.");
  if (connection.integration === "oauth_link") return refreshLinkedConnection(connection);
  let account;
  try { account = await retrieveMerchantAccount(connection.external_account_id); }
  catch (error) { logStripeFailure("verify-account", error); throw new HttpError(503, "Stripe account verification is temporarily unavailable. Please try again."); }
  if (!account.closed) assertMerchantAccount(account, connection.store_id, connection.livemode);
  else if (account.livemode !== connection.livemode) throw new HttpError(503, "Stripe account verification is temporarily unavailable.");
  const status = merchantAccountStatus(account);
  const { data, error } = await getSupabase().from("payment_connections").update(status)
    .eq("id", connection.id).eq("store_id", connection.store_id).eq("status", connection.status).select("*").maybeSingle();
  if (error || !data) throw new HttpError(503, "Payment settings changed. Please try again.");
  return data;
}
// An account the seller already owned and linked with Connect OAuth is an ordinary (v1) Standard account.
async function refreshLinkedConnection(connection: PaymentConnection) {
  let account;
  try { account = await getStripe().accounts.retrieve(connection.external_account_id); }
  catch (error) { logStripeFailure("verify-linked-account", error); throw new HttpError(503, "Stripe account verification is temporarily unavailable. Please try again."); }
  if (account.id !== connection.external_account_id) throw new HttpError(409, "This Stripe account does not match this store's payment setup.");
  const { data, error } = await getSupabase().from("payment_connections").update(accountStatus(account))
    .eq("id", connection.id).eq("store_id", connection.store_id).eq("status", connection.status).select("*").maybeSingle();
  if (error || !data) throw new HttpError(503, "Payment settings changed. Please try again.");
  return data;
}
export async function paymentContext(storeId = STORE_ID): Promise<StripePaymentContext> {
  const {requireSellingAccess}=await import('./billing-access');
  await requireSellingAccess(storeId);
  const connection = await currentStripeConnection(storeId);
  if (!connection) {
    if (storeId !== STORE_ID) throw new HttpError(503, "Connect Stripe before accepting payments.");
    return { provider: "stripe", storeId, livemode: stripeLivemode(), connectionId: null, accountId: null };
  }
  const verified = await refreshConnection(connection);
  if (!process.env.STRIPE_CONNECT_WEBHOOK_SECRET?.trim()) throw new HttpError(503, "Connected payments are temporarily unavailable. Please contact the store.");
  if (verified.status !== "connected" || !verified.charges_enabled || !verified.payouts_enabled) {
    throw new HttpError(503, "This store needs to finish its Stripe payment setup before accepting payments.");
  }
  return contextFromConnection(verified);
}
export async function findAccountConnection(accountId: string, livemode: boolean) {
  const { data, error } = await getSupabase().from("payment_connections").select("*")
    .eq("provider", "stripe").eq("external_account_id", accountId).eq("livemode", livemode).maybeSingle();
  if (error) throw new Error("Could not resolve the payment account");
  return data;
}
