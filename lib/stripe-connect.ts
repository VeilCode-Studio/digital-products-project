import "server-only";
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { getEnv } from "./env";
import { getSupabase } from "./supabase";
import { getStripe } from "./stripe";
import { getStore } from "./catalog";
import { STORE_ID } from "./store-config";
import { HttpError } from "./http";
import { assertStoreOwner, connectConfigured, connectEnabled, stripeLivemode } from "./payment-connections";
import { ACCOUNT_V2_INCLUDE, retrieveMerchantAccount, assertMerchantAccount, merchantAccountStatus, logStripeFailure } from "./stripe-account-v2";
import type { StripeOnboardingAccount } from "./database.types";
import { STRIPE_COUNTRIES } from "./stripe-countries";

export const CONNECT_COOKIE = "veilcode_stripe_connect";
export const CONNECT_TTL = 3600;
const stateHash = (value: string) => createHash("sha256").update(value).digest("hex");
type Provision = StripeOnboardingAccount;
function assertConnectEnabled() {
  if (!connectEnabled()) throw new HttpError(503, "Stripe connections are not enabled yet.");
  if (!connectConfigured()) throw new HttpError(503, "Stripe connection setup is incomplete. Please contact support.");
}
async function provisionFor(ownerId: string, storeId: string) {
  const { data, error } = await getSupabase().from("stripe_onboarding_accounts").select("*")
    .eq("store_id", storeId).eq("owner_user_id", ownerId).eq("livemode", stripeLivemode()).maybeSingle();
  if (error) throw new HttpError(503, "Stripe setup is temporarily unavailable. Please try again.");
  return data as Provision | null;
}
function accountGone(error: unknown) {
  const failure = error as { statusCode?: number; code?: string; type?: string } | null;
  return failure?.statusCode === 404 || failure?.code === "account_invalid" ||
    (failure?.statusCode === 403 && failure?.type === "StripePermissionError");
}
function checkProvision(account: Awaited<ReturnType<typeof retrieveMerchantAccount>>, provision: Provision) {
  assertMerchantAccount(account, provision.store_id, provision.livemode);
  if (account.closed || account.metadata?.provision_id !== provision.id || account.metadata?.owner_user_id !== provision.owner_user_id ||
      account.identity?.country?.toUpperCase() !== provision.country) throw new HttpError(409, "This Stripe account cannot be used for this store. Please contact support.");
}
async function onboardingLink(accountId: string, nonce: string) {
  const base = new URL("/api/admin/payments/stripe/callback", getEnv().APP_URL);
  base.searchParams.set("state", nonce);
  const refresh = new URL(base); refresh.pathname = "/api/admin/payments/stripe/refresh-onboarding";
  const link = await getStripe().v2.core.accountLinks.create({ account: accountId, use_case: {
    type: "account_onboarding", account_onboarding: { collection_options: { fields: "eventually_due" },
      return_url: base.toString(), refresh_url: refresh.toString() },
  } });
  if (link.livemode !== stripeLivemode() || link.account !== accountId) throw new HttpError(503, "Stripe returned an incompatible onboarding link.");
  const url = new URL(link.url);
  if (url.protocol !== "https:" || !(url.hostname === "stripe.com" || url.hostname.endsWith(".stripe.com"))) throw new HttpError(503, "Stripe returned an invalid onboarding link.");
  return link.url;
}
export async function startStripeConnection(ownerId: string, storeId = STORE_ID, selectedCountry?: unknown, retried = false): Promise<{ state: string; url: string }> {
  assertConnectEnabled(); await assertStoreOwner(ownerId, storeId);
  const [store, existing] = await Promise.all([getStore(storeId), provisionFor(ownerId, storeId)]);
  const country = typeof selectedCountry === "string" ? selectedCountry.toUpperCase() : existing?.country;
  if (!country || !STRIPE_COUNTRIES.some(code => code === country)) throw new HttpError(400, "Choose the country where your business is based.");
  if (existing && country !== existing.country) throw new HttpError(409, "Your Stripe business country is already saved. Continue with the existing setup.");
  const reserved = await getSupabase().rpc("reserve_stripe_onboarding_account", {
    p_store_id: storeId, p_owner_id: ownerId, p_livemode: stripeLivemode(), p_country: country, p_name: store.name, p_email: store.support_email,
  });
  const provision = reserved.data?.[0] as Provision | undefined;
  if (reserved.error || !provision || provision.owner_user_id !== ownerId || provision.store_id !== storeId || provision.country !== country) throw new HttpError(503, "Stripe setup could not be reserved. Please try again.");
  let accountId = provision.account_id;
  if (!accountId) {
    // Never repeat an unknown creation after Stripe's minimum 24h idempotency retention.
    if (Date.now() - Date.parse(provision.created_at) > 23 * 3600_000) throw new HttpError(503, "Your unfinished Stripe setup needs a support review. Please contact support.");
    let account;
    try {
      account = await getStripe().v2.core.accounts.create({ display_name: provision.display_name, contact_email: provision.contact_email,
        identity: { country: provision.country.toLowerCase() }, dashboard: "full",
        configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
        defaults: { responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } },
        metadata: { app: "veilcode-store", store_id: storeId, owner_user_id: ownerId, provision_id: provision.id }, include: ACCOUNT_V2_INCLUDE,
      }, { idempotencyKey: `merchant-v2-${provision.id}` });
    } catch (error) {
      logStripeFailure("create-account", error);
      const failure = error as { statusCode?: number; type?: string; requestId?: string };
      // A definite validation/auth rejection cannot have created an account.
      // Retain the reservation for ambiguous failures so retries stay idempotent.
      const rejected = (failure.statusCode === 400 && failure.type === "StripeInvalidRequestError") ||
        (failure.statusCode === 401 && failure.type === "StripeAuthenticationError") ||
        (failure.statusCode === 403 && failure.type === "StripePermissionError");
      if (rejected) await getSupabase().from("stripe_onboarding_accounts").delete().eq("id", provision.id).eq("owner_user_id", ownerId).is("account_id", null);
      if (failure.statusCode === 403 && failure.type === "StripePermissionError") {
        const reference = /^req_[A-Za-z0-9]{1,80}$/.test(failure.requestId ?? "") ? ` Reference: ${failure.requestId}.` : "";
        throw new HttpError(503, `Stripe denied permission to start account setup. Please contact support.${reference}`);
      }
      throw new HttpError(503, "Stripe could not start your account setup. Please try again or contact support.");
    }
    checkProvision(account, provision); accountId = account.id;
    const saved = await getSupabase().from("stripe_onboarding_accounts").update({ account_id: accountId }).eq("id", provision.id)
      .eq("owner_user_id", ownerId).is("account_id", null).select("account_id").maybeSingle();
    if (saved.error || (!saved.data && (await provisionFor(ownerId, storeId))?.account_id !== accountId)) throw new HttpError(503, "Stripe setup could not be saved. Please try again; your account will be reused.");
  } else {
    let saved;
    try { saved = await retrieveMerchantAccount(accountId); }
    catch (error) {
      // The saved account was deleted or rejected at Stripe (404), or the platform lost access to it.
      // Forget it once and start a fresh account rather than failing every click.
      if (!retried && accountGone(error)) {
        logStripeFailure("stale-account", error);
        const cleared = await getSupabase().from("stripe_onboarding_accounts").delete().eq("id", provision.id)
          .eq("owner_user_id", ownerId).eq("account_id", accountId);
        if (cleared.error) throw new HttpError(503, "Stripe setup could not be reset. Please contact support.");
        return startStripeConnection(ownerId, storeId, selectedCountry ?? provision.country, true);
      }
      throw error;
    }
    checkProvision(saved, provision);
  }
  const state = randomBytes(32).toString("base64url");
  const attempt = await getSupabase().from("payment_oauth_attempts").insert({ state_hash: stateHash(state), store_id: storeId,
    owner_user_id: ownerId, livemode: stripeLivemode(), expires_at: new Date(Date.now() + CONNECT_TTL * 1000).toISOString(), consumed_at: null, flow: "accounts_v2", account_id: accountId });
  if (attempt.error) throw new HttpError(503, "Stripe setup could not be started. Please try again.");
  return { state, url: await onboardingLink(accountId, state) };
}
async function verifiedAttempt(ownerId: string, storeId: string, params: URLSearchParams, cookieState?: string) {
  assertConnectEnabled(); await assertStoreOwner(ownerId, storeId);
  const state = params.get("state");
  if (!state || !cookieState || !/^[A-Za-z0-9_-]{43}$/.test(state) || !/^[A-Za-z0-9_-]{43}$/.test(cookieState) ||
      !timingSafeEqual(Buffer.from(state), Buffer.from(cookieState))) throw new HttpError(400, "Connection expired. Please start again from Store settings.");
  const { data, error } = await getSupabase().from("payment_oauth_attempts").select("account_id").eq("state_hash", stateHash(state)).eq("store_id", storeId)
    .eq("owner_user_id", ownerId).eq("livemode", stripeLivemode()).eq("flow", "accounts_v2").is("consumed_at", null)
    .gt("expires_at", new Date().toISOString()).maybeSingle();
  if (error || !data?.account_id) throw new HttpError(400, "Connection expired. Please start again from Store settings.");
  const provision = await provisionFor(ownerId, storeId);
  if (!provision || provision.account_id !== data.account_id) throw new HttpError(400, "Stripe setup does not belong to this store.");
  return { provision, state };
}
export async function refreshStripeOnboarding(ownerId: string, params: URLSearchParams, cookieState?: string, storeId = STORE_ID) {
  const { provision, state } = await verifiedAttempt(ownerId, storeId, params, cookieState);
  checkProvision(await retrieveMerchantAccount(provision.account_id!), provision);
  return onboardingLink(provision.account_id!, state);
}
export async function completeStripeConnection(ownerId: string, params: URLSearchParams, cookieState?: string, storeId = STORE_ID) {
  const { provision, state } = await verifiedAttempt(ownerId, storeId, params, cookieState);
  const account = await retrieveMerchantAccount(provision.account_id!); checkProvision(account, provision);
  const status = merchantAccountStatus(account);
  const activated = await getSupabase().rpc("activate_v2_payment_connection", { p_store_id: storeId, p_owner_id: ownerId, p_account_id: account.id,
    p_livemode: stripeLivemode(), p_charges_enabled: status.charges_enabled, p_payouts_enabled: status.payouts_enabled,
    p_country: status.country ?? "", p_requirements: status.requirements, p_attempt_hash: stateHash(state) });
  if (activated.error || !activated.data) throw new HttpError(409, "Could not save your Stripe connection. Please start setup again.");
  return status.status;
}
export async function disconnectStripe(ownerId: string, storeId = STORE_ID) {
  if (!connectEnabled()) throw new HttpError(503, "Stripe connections are not enabled yet.");
  await assertStoreOwner(ownerId, storeId);
  const { error } = await getSupabase().rpc("disconnect_stripe_connection", { p_store_id: storeId, p_owner_id: ownerId, p_livemode: stripeLivemode() });
  if (error) throw new HttpError(503, "Stripe could not be disconnected. Please try again.");
}
