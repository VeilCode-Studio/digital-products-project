import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { accountsRetrieve, accountsV2Retrieve, oauthAuthorizeUrl, oauthToken, OWNER_ID, resetFakes, state } from "./fakes";
import { startStripeOAuth, completeStripeOAuth } from "../lib/stripe-oauth";
import { startStripeConnection } from "../lib/stripe-connect";
import { currentStripeConnection, oauthAvailable, paymentContext, refreshConnection } from "../lib/payment-connections";
import { STORE_ID } from "../lib/store-config";

beforeEach(() => {
  resetFakes(); vi.stubEnv("STRIPE_CONNECT_ENABLED", "true");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
const params = (nonce: string, extra: Record<string, string> = {}) => new URLSearchParams({ state: nonce, code: "ac_code_123", ...extra });

describe("linking an existing Stripe account (Connect OAuth)", () => {
  it("stays hidden until the Connect client ID is configured, without touching Accounts v2", async () => {
    expect(oauthAvailable()).toBe(true);
    vi.stubEnv("STRIPE_CONNECT_CLIENT_ID", "");
    expect(oauthAvailable()).toBe(false);
    await expect(startStripeOAuth(OWNER_ID, STORE_ID)).rejects.toThrow("isn't available");
    await expect(startStripeConnection(OWNER_ID, STORE_ID, "GB")).resolves.toMatchObject({ url: expect.any(String) });
  });
  it("starts with a one-time state bound to the owner, store and mode", async () => {
    const { state: nonce, url } = await startStripeOAuth(OWNER_ID, STORE_ID);
    const link = new URL(url);
    expect(link.hostname).toBe("connect.stripe.com");
    expect(oauthAuthorizeUrl).toHaveBeenCalledWith(expect.objectContaining({ client_id: "ca_testclientid1234567890", scope: "read_write", state: nonce, redirect_uri: expect.stringContaining("/api/admin/payments/stripe/oauth-callback") }));
    expect(state.payment_oauth_attempts[0]).toMatchObject({ flow: "oauth", store_id: STORE_ID, owner_user_id: OWNER_ID, livemode: false, consumed_at: null });
    expect(state.payment_oauth_attempts[0].state_hash).not.toContain(nonce);
  });
  it("links the account the seller approved and lets it take payments", async () => {
    const { state: nonce } = await startStripeOAuth(OWNER_ID, STORE_ID);
    expect(await completeStripeOAuth(OWNER_ID, params(nonce), nonce, STORE_ID)).toBe("connected");
    expect(oauthToken).toHaveBeenCalledWith({ grant_type: "authorization_code", code: "ac_code_123" });
    expect(state.payment_connections[0]).toMatchObject({ external_account_id: "acct_seller", integration: "oauth_link", status: "connected", is_current: true });
    expect((await currentStripeConnection(STORE_ID))?.status).toBe("connected");
    await expect(paymentContext(STORE_ID)).resolves.toMatchObject({ accountId: "acct_seller" });
    expect(accountsV2Retrieve).not.toHaveBeenCalled();
    await expect(completeStripeOAuth(OWNER_ID, params(nonce), nonce, STORE_ID)).rejects.toThrow("expired");
  });
  it("saves a not-yet-ready account as needing action instead of connected", async () => {
    accountsRetrieve.mockResolvedValue({ id: "acct_seller", country: "US", charges_enabled: false, payouts_enabled: false, capabilities: { card_payments: "inactive" }, requirements: { currently_due: ["external_account"] } });
    const { state: nonce } = await startStripeOAuth(OWNER_ID, STORE_ID);
    expect(await completeStripeOAuth(OWNER_ID, params(nonce), nonce, STORE_ID)).toBe("restricted");
    await expect(paymentContext(STORE_ID)).rejects.toThrow("finish its Stripe payment setup");
  });
  it("treats Cancel as nothing linked and leaves the attempt usable", async () => {
    const { state: nonce } = await startStripeOAuth(OWNER_ID, STORE_ID);
    expect(await completeStripeOAuth(OWNER_ID, new URLSearchParams({ state: nonce, error: "access_denied" }), nonce, STORE_ID)).toBe("cancelled");
    expect(oauthToken).not.toHaveBeenCalled(); expect(state.payment_connections).toHaveLength(0);
  });
  it("rejects a forged, replayed, expired or other-browser return", async () => {
    const { state: nonce } = await startStripeOAuth(OWNER_ID, STORE_ID);
    await expect(completeStripeOAuth(OWNER_ID, params(nonce), "x".repeat(43), STORE_ID)).rejects.toThrow("expired");
    await expect(completeStripeOAuth(OWNER_ID, params(nonce), undefined, STORE_ID)).rejects.toThrow("expired");
    await expect(completeStripeOAuth(randomUUID(), params(nonce), nonce, STORE_ID)).rejects.toThrow();
    state.payment_oauth_attempts[0].expires_at = new Date(Date.now() - 1000).toISOString();
    await expect(completeStripeOAuth(OWNER_ID, params(nonce), nonce, STORE_ID)).rejects.toThrow("expired");
    expect(oauthToken).not.toHaveBeenCalled(); expect(state.payment_connections).toHaveLength(0);
  });
  it("refuses an account from the other mode or already linked to another store", async () => {
    const { state: nonce } = await startStripeOAuth(OWNER_ID, STORE_ID);
    oauthToken.mockResolvedValueOnce({ stripe_user_id: "acct_seller", livemode: true });
    await expect(completeStripeOAuth(OWNER_ID, params(nonce), nonce, STORE_ID)).rejects.toThrow("cannot be used");
    expect(state.payment_connections).toHaveLength(0);
    state.payment_connections.push({ id: randomUUID(), store_id: randomUUID(), provider: "stripe", external_account_id: "acct_seller", livemode: false, is_current: true, status: "connected", charges_enabled: true, payouts_enabled: true, country: "US", requirements: [], created_at: "", updated_at: "" });
    await expect(completeStripeOAuth(OWNER_ID, params(nonce), nonce, STORE_ID)).rejects.toThrow("another store");
  });
  it("refreshes a linked account through the ordinary account API, never the v2 one", async () => {
    const { state: nonce } = await startStripeOAuth(OWNER_ID, STORE_ID);
    await completeStripeOAuth(OWNER_ID, params(nonce), nonce, STORE_ID);
    accountsRetrieve.mockResolvedValueOnce({ id: "acct_seller", country: "US", charges_enabled: false, payouts_enabled: true, capabilities: { card_payments: "inactive" }, requirements: { currently_due: [] } });
    const refreshed = await refreshConnection((await currentStripeConnection(STORE_ID))!);
    expect(refreshed.status).toBe("restricted");
    expect(accountsV2Retrieve).not.toHaveBeenCalled();
  });
});
