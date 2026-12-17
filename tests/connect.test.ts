import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { accountsV2Create, accountsV2Retrieve, accountLinksCreate, v2Account, parseEventNotification, constructEvent, oauthToken, oauthDeauthorize, OWNER_ID, pricesCreate, productsUpdate, resetFakes, seedProduct, sendEmail, sessionsCreate, sessionsRetrieve, state } from "./fakes";
import { startStripeConnection, completeStripeConnection, disconnectStripe, refreshStripeOnboarding } from "../lib/stripe-connect";
import { currentStripeConnection, paymentContext } from "../lib/payment-connections";
import { startCheckout } from "../lib/checkout";
import { STORE_ID } from "../lib/store-config";
import type { PaymentConnection } from "../lib/payment.types";
import { POST as connectedWebhook } from "../app/api/stripe-connect-webhook/route";
import { POST as platformWebhook } from "../app/api/stripe-webhook/route";
import { POST as paymentAction } from "../app/api/admin/payments/stripe/[action]/route";
import { GET as callback } from "../app/api/admin/payments/stripe/callback/route";
import { POST as accountWebhook } from "../app/api/stripe-connect-events/route";
import { stubDevelopment } from "./env";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (key: string) => jar.has(key) ? { value: jar.get(key) } : undefined, set: (key: string, value: string) => jar.set(key, value) }) }));
function connection(overrides: Partial<PaymentConnection> = {}) {
  const c: PaymentConnection = { id: randomUUID(), store_id: STORE_ID, provider: "stripe", external_account_id: "acct_seller", livemode: false, is_current: true, status: "connected", charges_enabled: true, payouts_enabled: true, country: "GB", requirements: [], created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...overrides };
  state.payment_connections.push(c); return c;
}
function event(account = "acct_seller", changes: Record<string, unknown> = {}) {
  const checkout = state.checkouts[0];
  return new Request("https://delivery.example.com/api/stripe-connect-webhook", { method: "POST", headers: { "stripe-signature": "sig_connected" }, body: JSON.stringify({
    id: "evt_connected", type: "checkout.session.completed", livemode: false, account,
    data: { object: { id: checkout?.stripe_session_id, mode: "payment", payment_status: "paid", client_reference_id: checkout?.id,
      currency: checkout?.currency, amount_subtotal: checkout?.amount, amount_total: checkout?.amount,
      customer_details: { email: "buyer@example.com" }, metadata: { app: "veilcode-store", checkout_id: checkout?.id, store_id: checkout?.store_id, product_id: checkout?.product_id } } }, ...changes,
  }) });
}
beforeEach(() => {
  resetFakes(); jar.clear(); vi.stubEnv("STRIPE_CONNECT_ENABLED", "true");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("Accounts v2 onboarding", () => {
  it("requires both lifecycle and checkout webhooks, but no OAuth client ID", async () => {
    vi.stubEnv("STRIPE_CONNECT_CLIENT_ID", "");
    const started = await startStripeConnection(OWNER_ID, STORE_ID, "GB");
    expect(new URL(started.url).hostname).toBe("connect.stripe.com");
    for (const key of ["STRIPE_CONNECT_WEBHOOK_SECRET", "STRIPE_CONNECT_V2_WEBHOOK_SECRET"]) {
      vi.stubEnv(key, ""); await expect(startStripeConnection(OWNER_ID, STORE_ID, "GB")).rejects.toThrow("setup is incomplete"); vi.stubEnv(key, "whsec_example");
    }
    expect(oauthToken).not.toHaveBeenCalled();
  });
  it("creates a merchant with Stripe fees, losses and full Dashboard, binding the browser and workspace", async () => {
    const started = await startStripeConnection(OWNER_ID, STORE_ID, "GB");
    expect(accountsV2Create).toHaveBeenCalledWith(expect.objectContaining({ identity: { country: "gb" }, dashboard: "full", configuration: { merchant: { capabilities: { card_payments: { requested: true } } } }, defaults: { responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } }, metadata: expect.objectContaining({ store_id: STORE_ID, owner_user_id: OWNER_ID }) }), expect.objectContaining({ idempotencyKey: expect.stringMatching(/^merchant-v2-/) }));
    expect(accountLinksCreate).toHaveBeenCalledWith(expect.objectContaining({ account: "acct_created0", use_case: expect.objectContaining({ type: "account_onboarding", account_onboarding: expect.objectContaining({ return_url: expect.stringContaining("/callback?state="), refresh_url: expect.stringContaining("/refresh-onboarding?state=") }) }) }));
    expect(state.payment_oauth_attempts[0]).toMatchObject({ flow: "accounts_v2", account_id: "acct_created0", store_id: STORE_ID, owner_user_id: OWNER_ID, livemode: false, consumed_at: null });
    expect(state.payment_oauth_attempts[0].state_hash).not.toContain(started.state);
  });
  it("reuses the account on concurrent starts, later retries and link refreshes", async () => {
    const [one, two] = await Promise.all([startStripeConnection(OWNER_ID, STORE_ID, "GB"), startStripeConnection(OWNER_ID, STORE_ID, "GB")]);
    expect(state.stripe_onboarding_accounts).toHaveLength(1); expect(state.v2Accounts.size).toBe(1);
    expect(one.state).not.toBe(two.state);
    await refreshStripeOnboarding(OWNER_ID, new URLSearchParams({ state: one.state }), one.state);
    await startStripeConnection(OWNER_ID);
    expect(state.v2Accounts.size).toBe(1);
    await expect(startStripeConnection(OWNER_ID, STORE_ID, "US")).rejects.toThrow("already saved");
  });
  it("preserves creation parameters across a transient failure and refuses expired unknown creates", async () => {
    accountsV2Create.mockRejectedValueOnce({ statusCode: 503 });
    await expect(startStripeConnection(OWNER_ID, STORE_ID, "GB")).rejects.toThrow("could not start");
    const original = accountsV2Create.mock.calls[0]; state.stores[0].name = "Renamed";
    await startStripeConnection(OWNER_ID, STORE_ID, "GB"); expect(accountsV2Create.mock.calls[1]).toEqual(original);
    state.stripe_onboarding_accounts[0].account_id = null; state.stripe_onboarding_accounts[0].created_at = new Date(Date.now() - 24 * 3600_000).toISOString();
    await expect(startStripeConnection(OWNER_ID, STORE_ID, "GB")).rejects.toThrow("support review");
    expect(accountsV2Create).toHaveBeenCalledTimes(2);
  });
  it("replaces a saved account that no longer exists at Stripe, once", async () => {
    await startStripeConnection(OWNER_ID, STORE_ID, "GB");
    const old = state.stripe_onboarding_accounts[0].account_id;
    accountsV2Retrieve.mockRejectedValueOnce({ statusCode: 404, type: "StripeInvalidRequestError", code: "not_found" });
    state.stripe_onboarding_accounts[0].created_at = new Date(Date.now() - 48 * 3600_000).toISOString();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const again = await startStripeConnection(OWNER_ID, STORE_ID);
    expect(new URL(again.url).hostname).toBe("connect.stripe.com");
    expect(state.stripe_onboarding_accounts).toHaveLength(1);
    expect(state.stripe_onboarding_accounts[0].account_id).not.toBe(old);
    expect(state.stripe_onboarding_accounts[0].country).toBe("GB");
    accountsV2Retrieve.mockRejectedValueOnce({ statusCode: 500 });
    await expect(startStripeConnection(OWNER_ID, STORE_ID)).rejects.toMatchObject({ statusCode: 500 });
  });
  it("releases a definitively denied creation and provides a safe support reference", async () => {
    accountsV2Create.mockRejectedValueOnce({ statusCode: 403, type: "StripePermissionError", code: "forbidden", requestId: "req_denied123", message: "private provider details" });
    await expect(startStripeConnection(OWNER_ID, STORE_ID, "GB")).rejects.toThrow("Stripe denied permission to start account setup. Please contact support. Reference: req_denied123.");
    expect(state.stripe_onboarding_accounts).toHaveLength(0);
    expect(state.payment_oauth_attempts).toHaveLength(0);
    expect(state.v2Accounts.size).toBe(0);
    expect(accountLinksCreate).not.toHaveBeenCalled();
    await startStripeConnection(OWNER_ID, STORE_ID, "GB");
    expect(state.stripe_onboarding_accounts).toHaveLength(1);
    expect(state.v2Accounts.size).toBe(1);
  });
  it("rejects invalid countries, cross-origin requests, anonymous users and non-owners", async () => {
    await expect(startStripeConnection(OWNER_ID, STORE_ID, "ZZ")).rejects.toMatchObject({ status: 400 });
    await expect(startStripeConnection(randomUUID(), STORE_ID, "GB")).rejects.toMatchObject({ status: 403 });
    const req = (origin: string) => new Request("https://delivery.example.com/api/admin/payments/stripe/start", { method: "POST", headers: { origin }, body: JSON.stringify({ country: "GB" }) });
    expect((await paymentAction(req("https://evil.example"), { params: Promise.resolve({ action: "start" }) })).status).toBe(403);
    expect((await paymentAction(req("https://delivery.example.com"), { params: Promise.resolve({ action: "start" }) })).status).toBe(401);
    expect(state.payment_oauth_attempts).toHaveLength(0); expect(accountsV2Create).not.toHaveBeenCalled();
  });
  it("allows only one atomic activation per valid browser return", async () => {
    const { state: nonce } = await startStripeConnection(OWNER_ID, STORE_ID, "GB");
    const params = new URLSearchParams({ state: nonce });
    const results = await Promise.allSettled([completeStripeConnection(OWNER_ID, params, nonce), completeStripeConnection(OWNER_ID, params, nonce)]);
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect((await currentStripeConnection())?.external_account_id).toBe("acct_created0");
    expect(oauthToken).not.toHaveBeenCalled();
  });
  it("rejects missing/expired browser state, wrong mode and incompatible responsibilities", async () => {
    const { state: nonce } = await startStripeConnection(OWNER_ID, STORE_ID, "GB");
    const params = new URLSearchParams({ state: nonce });
    await expect(completeStripeConnection(OWNER_ID, params, "x".repeat(43))).rejects.toThrow("expired");
    accountsV2Retrieve.mockResolvedValueOnce(v2Account({ id: "acct_created0", livemode: true }));
    await expect(completeStripeConnection(OWNER_ID, params, nonce)).rejects.toThrow("does not match");
    accountsV2Retrieve.mockResolvedValueOnce(v2Account({ id: "acct_created0", defaults: { responsibilities: { fees_collector: "application", losses_collector: "application" } } }));
    await expect(completeStripeConnection(OWNER_ID, params, nonce)).rejects.toThrow("does not match");
    state.payment_oauth_attempts[0].expires_at = new Date(Date.now() - 1000).toISOString();
    await expect(completeStripeConnection(OWNER_ID, params, nonce)).rejects.toThrow("expired");
    expect(state.payment_connections).toHaveLength(0);
  });
  it("never treats a return URL as proof of active capabilities", async () => {
    const { state: nonce } = await startStripeConnection(OWNER_ID, STORE_ID, "GB");
    accountsV2Retrieve.mockResolvedValueOnce(v2Account({ id: "acct_created0", configuration: { merchant: { capabilities: { card_payments: { status: "pending" } } } } }));
    expect(await completeStripeConnection(OWNER_ID, new URLSearchParams({ state: nonce }), nonce)).toBe("restricted");
    expect(state.payment_connections[0]).toMatchObject({ status: "restricted", charges_enabled: false, payouts_enabled: false });
  });
  it("does not allow a delayed return to undo disconnect", async () => {
    connection(); const { state: nonce } = await startStripeConnection(OWNER_ID, STORE_ID, "GB");
    const account = v2Account({ id: "acct_created0" });
    accountsV2Retrieve.mockImplementationOnce(async () => { await disconnectStripe(OWNER_ID); return account; });
    await expect(completeStripeConnection(OWNER_ID, new URLSearchParams({ state: nonce }), nonce)).rejects.toThrow("Could not save");
    expect(state.payment_connections[0].status).toBe("disconnected");
  });
  it("retains historical payment records on reconnect and sanitizes callback errors", async () => {
    const old = connection({ external_account_id: "acct_previous", integration: "oauth" });
    const { state: nonce } = await startStripeConnection(OWNER_ID, STORE_ID, "GB");
    await completeStripeConnection(OWNER_ID, new URLSearchParams({ state: nonce }), nonce);
    expect(state.payment_connections).toHaveLength(2); expect(old.is_current).toBe(false);
    jar.set("veilcode_owner", "owner-token");
    const response = await callback(new Request("https://delivery.example.com/api/admin/payments/stripe/callback?state=invalid"));
    expect(response.status).toBe(303); expect(response.headers.get("location")).toBe("https://delivery.example.com/admin/settings?payment=failed");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });
});

describe("connected-account checkout and delivery", () => {
  it("creates account-scoped products and prices, then fulfills duplicate paid events once", async () => {
    const c = connection(); const product = seedProduct();
    await startCheckout(product.id, randomUUID());
    expect(pricesCreate).toHaveBeenCalledWith(expect.objectContaining({ unit_amount: product.price_amount }), expect.objectContaining({ stripeAccount: c.external_account_id }));
    expect(productsUpdate).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ name: product.name }), { stripeAccount: c.external_account_id });
    expect(sessionsCreate).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({ stripeAccount: c.external_account_id }));
    expect(state.checkouts[0].payment_connection_id).toBe(c.id);
    expect(state.product_payment_refs[0].connection_id).toBe(c.id);
    expect(product.stripe_price_id).toBe("price_seed");
    expect((await connectedWebhook(event())).status).toBe(200);
    expect((await connectedWebhook(event())).status).toBe(200);
    expect(state.orders[0]).toMatchObject({ store_id: STORE_ID, payment_connection_id: c.id, email_status: "sent" });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(constructEvent).toHaveBeenCalledWith(expect.any(String), "sig_connected", "whsec_connected");
  });
  it("never fulfills a paid event from a different account, mode, or endpoint scope", async () => {
    connection(); const product = seedProduct(); await startCheckout(product.id, randomUUID());
    connection({ external_account_id: "acct_other", is_current: false });
    await connectedWebhook(event("acct_other"));
    await connectedWebhook(event("acct_seller", { livemode: true }));
    await platformWebhook(event());
    expect(sendEmail).not.toHaveBeenCalled(); expect(state.orders).toHaveLength(0);
  });
  it("does not let localhost delivery claim a checkout reserved on the public origin", async () => {
    connection(); const product = seedProduct(); await startCheckout(product.id, randomUUID());
    stubDevelopment();
    expect((await connectedWebhook(event())).status).toBe(200);
    expect(sendEmail).not.toHaveBeenCalled();
  });
  it("pauses checkout after disconnection without falling back, even if linking is disabled", async () => {
    connection();
    await disconnectStripe(OWNER_ID);
    expect(oauthDeauthorize).not.toHaveBeenCalled();
    vi.stubEnv("STRIPE_CONNECT_ENABLED", "false");
    await expect(paymentContext()).rejects.toThrow("finish its Stripe");
    expect(sessionsCreate).not.toHaveBeenCalled();
  });
  it("checks current Stripe readiness and fails closed on provider outages", async () => {
    connection(); const product = seedProduct();
    accountsV2Retrieve.mockResolvedValueOnce(v2Account({ configuration: { merchant: { capabilities: { card_payments: { status: "active" }, stripe_balance: { payouts: { status: "pending" } } } } } }));
    await expect(startCheckout(product.id, randomUUID())).rejects.toThrow("finish its Stripe");
    accountsV2Retrieve.mockRejectedValueOnce(new Error("network outage"));
    await expect(startCheckout(product.id, randomUUID())).rejects.toThrow("verification is temporarily unavailable");
    expect(sessionsCreate).not.toHaveBeenCalled();
  });
  it("does not reuse a checkout after the selected account changes", async () => {
    const old = connection(); const product = seedProduct(); const id = randomUUID();
    await startCheckout(product.id, id);
    old.is_current = false; connection({ external_account_id: "acct_new" });
    await expect(startCheckout(product.id, id)).rejects.toThrow("payment account changed");
    expect(sessionsRetrieve).not.toHaveBeenCalled();
  });
  it("retrieves an existing session in the same connected-account scope", async () => {
    const c = connection(); const product = seedProduct(); const id = randomUUID();
    await startCheckout(product.id, id); await startCheckout(product.id, id);
    expect(sessionsCreate).toHaveBeenCalledTimes(1);
    expect(sessionsRetrieve).toHaveBeenCalledWith(state.checkouts[0].stripe_session_id, {}, { stripeAccount: c.external_account_id });
  });
  it("rejects modified totals and unknown connected accounts before delivery", async () => {
    connection(); const product = seedProduct(); await startCheckout(product.id, randomUUID());
    const request = event(); const body = await request.json(); body.data.object.amount_subtotal = 1;
    const altered = new Request(request.url, { method: "POST", headers: { "stripe-signature": "sig_connected" }, body: JSON.stringify(body) });
    await connectedWebhook(altered); await connectedWebhook(event("acct_unknown"));
    expect(sendEmail).not.toHaveBeenCalled(); expect(state.orders).toHaveLength(0);
  });
  it("fulfills already-paid historical purchases after disconnection and handles deauthorization", async () => {
    const c = connection(); const product = seedProduct(); await startCheckout(product.id, randomUUID());
    expect((await connectedWebhook(event("acct_seller", { type: "account.application.deauthorized" }))).status).toBe(200);
    expect(c.status).toBe("disconnected");
    expect((await connectedWebhook(event())).status).toBe(200);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });
  it("ignores a revocation created before the account was reauthorized", async () => {
    const c = connection();
    await connectedWebhook(event("acct_seller", { type: "account.application.deauthorized", created: Math.floor(Date.now() / 1000) - 60 }));
    expect(c.status).toBe("connected");
  });
  it("does not allow the same Stripe account to be attached to another store", async () => {
    connection({ store_id: randomUUID(), external_account_id: "acct_created0" });
    const { state: nonce } = await startStripeConnection(OWNER_ID, STORE_ID, "GB");
    await expect(completeStripeConnection(OWNER_ID, new URLSearchParams({ state: nonce, code: "ac_authorized" }), nonce)).rejects.toThrow("Could not save");
    expect(state.payment_connections).toHaveLength(1);
  });
});

describe("v2 lifecycle notifications", () => {
  function notification(id = "acct_seller", signature = "sig") { return new Request("https://delivery.example.com/api/stripe-connect-events", { method: "POST", headers: { "stripe-signature": signature }, body: JSON.stringify({ type: "v2.core.account[requirements].updated", related_object: { id, type: "v2.core.account" } }) }); }
  it("verifies signatures, ignores unknown accounts and updates from fresh provider state", async () => {
    const c = connection();
    parseEventNotification.mockImplementationOnce(() => { throw new Error("bad signature"); });
    expect((await accountWebhook(notification())).status).toBe(400);
    expect((await accountWebhook(notification("acct_unknown"))).status).toBe(200); expect(accountsV2Retrieve).not.toHaveBeenCalled();
    accountsV2Retrieve.mockResolvedValueOnce(v2Account({ closed: true }));
    expect((await accountWebhook(notification())).status).toBe(200); expect(c.status).toBe("disconnected");
    await accountWebhook(notification()); expect(accountsV2Retrieve).toHaveBeenCalledTimes(1);
  });
  it("does not silently upgrade historical OAuth accounts or mix live/test modes", async () => {
    const c = connection({ integration: "oauth" }); await accountWebhook(notification()); expect(accountsV2Retrieve).not.toHaveBeenCalled();
    c.integration = "accounts_v2"; accountsV2Retrieve.mockResolvedValueOnce(v2Account({ livemode: true }));
    expect((await accountWebhook(notification())).status).toBe(500); expect(c.status).toBe("connected");
    await expect(paymentContext(randomUUID())).rejects.toThrow("Connect Stripe");
  });
});
