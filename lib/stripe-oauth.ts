import "server-only";
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { getEnv } from "./env";
import { getSupabase } from "./supabase";
import { getStripe } from "./stripe";
import { STORE_ID } from "./store-config";
import { HttpError } from "./http";
import { assertStoreOwner, accountStatus, connectConfigured, connectEnabled, oauthClientId, stripeLivemode } from "./payment-connections";
import { CONNECT_TTL } from "./stripe-connect";
import { logStripeFailure } from "./stripe-account-v2";

// Links a Stripe account the seller already owns. Accounts v2 onboarding (stripe-connect.ts) is untouched:
// this is the second way in, used only when the seller says they already have Stripe.
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const STATE = /^[A-Za-z0-9_-]{43}$/;
export const oauthRedirectUri = () => new URL("/api/admin/payments/stripe/oauth-callback", getEnv().APP_URL).toString();

export async function startStripeOAuth(ownerId: string, storeId = STORE_ID, country?: unknown) {
  if (!connectEnabled()) throw new HttpError(503, "Stripe connections are not enabled yet.");
  const clientId = oauthClientId();
  if (!connectConfigured() || !clientId) throw new HttpError(503, "Linking an existing Stripe account isn't available yet.");
  await assertStoreOwner(ownerId, storeId);
  const state = randomBytes(32).toString("base64url");
  const attempt = await getSupabase().from("payment_oauth_attempts").insert({ state_hash: hash(state), store_id: storeId, owner_user_id: ownerId,
    livemode: stripeLivemode(), expires_at: new Date(Date.now() + CONNECT_TTL * 1000).toISOString(), consumed_at: null, flow: "oauth" });
  if (attempt.error) throw new HttpError(503, "Stripe could not be opened. Please try again.");
  const url = getStripe().oauth.authorizeUrl({ response_type: "code", client_id: clientId, scope: "read_write", redirect_uri: oauthRedirectUri(), state,
    // Pre-selects the country on Stripe's sign-up screen; existing accounts just sign in.
    ...(typeof country === "string" && /^[A-Za-z]{2}$/.test(country) ? { stripe_user: { country: country.toUpperCase() } } : {}) });
  if (new URL(url).hostname !== "connect.stripe.com") throw new HttpError(503, "Stripe returned an invalid link.");
  return { state, url };
}

export async function completeStripeOAuth(ownerId: string, params: URLSearchParams, cookieState?: string, storeId = STORE_ID) {
  if (!connectEnabled()) throw new HttpError(503, "Stripe connections are not enabled yet.");
  await assertStoreOwner(ownerId, storeId);
  const state = params.get("state");
  if (!state || !cookieState || !STATE.test(state) || !STATE.test(cookieState) || !timingSafeEqual(Buffer.from(state), Buffer.from(cookieState)))
    throw new HttpError(400, "Connection expired. Please start again from Store settings.");
  const found = await getSupabase().from("payment_oauth_attempts").select("state_hash").eq("state_hash", hash(state)).eq("store_id", storeId)
    .eq("owner_user_id", ownerId).eq("livemode", stripeLivemode()).eq("flow", "oauth").is("consumed_at", null).gt("expires_at", new Date().toISOString()).maybeSingle();
  if (found.error || !found.data) throw new HttpError(400, "Connection expired. Please start again from Store settings.");
  // The seller pressed Cancel on Stripe's screen: nothing is linked and the attempt stays unused.
  if (params.get("error") === "access_denied") return "cancelled" as const;
  const code = params.get("code");
  if (!code || !/^[A-Za-z0-9_.-]{1,255}$/.test(code)) throw new HttpError(400, "Stripe did not confirm the connection. Please try again.");
  let token;
  try { token = await getStripe().oauth.token({ grant_type: "authorization_code", code }); }
  catch (error) { logStripeFailure("oauth-token", error); throw new HttpError(503, "Stripe could not confirm the connection. Please try again."); }
  const accountId = token.stripe_user_id;
  if (!accountId || !/^acct_[A-Za-z0-9]+$/.test(accountId) || token.livemode !== stripeLivemode()) throw new HttpError(409, "This Stripe account cannot be used here.");
  let account;
  try { account = await getStripe().accounts.retrieve(accountId); }
  catch (error) { logStripeFailure("oauth-verify-account", error); throw new HttpError(503, "Stripe account verification is temporarily unavailable. Please try again."); }
  if (account.id !== accountId) throw new HttpError(409, "This Stripe account cannot be used here.");
  const status = accountStatus(account);
  const activated = await getSupabase().rpc("activate_oauth_link_connection", { p_store_id: storeId, p_owner_id: ownerId, p_account_id: accountId,
    p_livemode: stripeLivemode(), p_charges_enabled: status.charges_enabled, p_payouts_enabled: status.payouts_enabled,
    p_country: status.country ?? "", p_requirements: status.requirements, p_attempt_hash: hash(state) });
  if (activated.error || !activated.data) throw new HttpError(409, "This Stripe account is already connected to another store, or could not be saved.");
  return status.status;
}
