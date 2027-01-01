import { randomUUID } from "node:crypto";
import { beforeEach, expect, it, vi } from "vitest";
import { resetFakes, seedProduct, seedStorefront, state, OWNER_ID, sessionsCreate, refundsCreate, intentsCapture, intentsCancel, sendEmail, rpc } from "./fakes";
import { fakeSupabaseKey, stubDevelopment } from "./env";
import { STORE_ID } from "../lib/store-config";
import { purchaseTarget } from "../lib/domain-purchase.types";
import { startDomainPurchase } from "../lib/domain-purchase-checkout";
import { domainPurchaseContext, domainPurchaseMode } from "../lib/domain-purchase-mode";
import { domainPurchaseStatus } from "../lib/domain-purchase-status";
import { handleStripeWebhook } from "../lib/stripe-webhook";
import { advanceDomainPurchase } from "../lib/domain-purchase-fulfillment";
import { GET, POST } from "../app/api/admin/domain-purchases/route";

const login = vi.hoisted(() => ({ token: "owner-token" as string | null }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => login.token ? { value: login.token } : undefined }) }));

const quote = { domain: "leadtokickoff.com", available: true, years: 1, price: 6.99, renewalPrice: 12.03 };
const contact = { firstName: "Domain", lastName: "Test", email: "domain-test@example.com", phone: "+14155550123", address1: "123 Test Street", address2: "", city: "San Francisco", state: "CA", zip: "94105", country: "US", companyName: "" };
const input = () => ({ requestId: randomUUID(), productId: "domain-product", hostname: quote.domain, expectedPrice: 9.99, expectedRenewalPrice: 15.99, expectedYears: quote.years, renew: false, contact, acceptTerms: true });
const context = () => domainPurchaseContext(OWNER_ID, STORE_ID);
const webhook = (session: object, type = "checkout.session.completed") => handleStripeWebhook(new Request("http://localhost:3000/api/webhooks/stripe", { method: "POST", headers: { "stripe-signature": "verified-by-test-adapter" }, body: JSON.stringify({ type, livemode: false, data: { object: session } }) }));
beforeEach(() => {
  resetFakes(); rpc.mockClear(); login.token = "owner-token";
  stubDevelopment({ DOMAIN_PURCHASE_MODE: "sandbox", DOMAIN_PURCHASE_PREVIEW: "true", VERCEL_TARGET_ENV: "" });
  seedProduct({ id: "domain-product" });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.endsWith("/contact-info/schema")) return Response.json({});
    if (url.endsWith("/search")) return Response.json({ results: [quote] });
    throw new Error("Unexpected provider call in sandbox");
  }));
  sessionsCreate.mockImplementation(async (body, options) => {
    const previous = [...state.sessions.values()].find((s) => s._key === options?.idempotencyKey);
    if (previous) return previous;
    const session = { id: `cs_test_${state.sessions.size}`, object: "checkout.session", status: "open", payment_status: "unpaid", livemode: false,
      mode: body.mode, currency: "usd", amount_total: 999, amount_subtotal: 999, client_reference_id: body.client_reference_id,
      metadata: body.metadata, payment_intent: null, url: "https://checkout.stripe.com/c/pay/test", _key: options?.idempotencyKey };
    state.sessions.set(session.id, session); return session;
  });
});
async function checkout(scenario = "success") {
  const request = { ...input(), simulationScenario: scenario };
  const result = await startDomainPurchase(request, context());
  const row = state.domain_purchases[0];
  return { request, result, row, session: state.sessions.get(row.stripe_session_id!)! };
}
it("buys a domain for a multi-product storefront and connects it there", async () => {
  const front = seedStorefront();
  const result = await startDomainPurchase({ ...input(), productId: `storefront:${front.id}` }, context());
  const row = state.domain_purchases[0];
  expect(result).toBeTruthy(); expect(row).toMatchObject({ storefront_id: front.id, product_id: null });
  expect(purchaseTarget(row as never)).toBe(`storefront:${front.id}`);
  await webhook(paid(state.sessions.get(row.stripe_session_id as string)!));
  expect(state.domain_purchases[0].status).toBe("registered");
});
it("refuses another workspace's storefront", async () => {
  const front = seedStorefront(undefined, randomUUID());
  await expect(startDomainPurchase({ ...input(), productId: `storefront:${front.id}` }, context())).rejects.toMatchObject({ status: 404 });
  expect(sessionsCreate).not.toHaveBeenCalled(); expect(state.domain_purchases).toHaveLength(0);
});
/** Checkout finished: the card is held, which Stripe still calls unpaid. */
function paid(session: Record<string, unknown>, intent: object = {}) {
  if (!state.paymentIntents.has("pi_domain")) state.paymentIntents.set("pi_domain", { id: "pi_domain", status: "requires_capture", amount: 999, currency: "usd", metadata: { purchase_id: session.client_reference_id }, ...intent });
  return { ...session, status: "complete", payment_status: "unpaid", payment_intent: "pi_domain" };
}

it("freezes contact/terms, creates an idempotent server-priced checkout, and reopens the same session", async () => {
  const { request, result, row } = await checkout();
  expect(row).toMatchObject({ amount: 999, registrar_amount: 699, renewal_amount: 1599, auto_renew: false, terms_version: "2027-01-01-v3", contact, status: "checkout_pending", capture_method: "manual" });
  const [body, options] = sessionsCreate.mock.calls[0];
  expect(body).toMatchObject({ client_reference_id: row.id, line_items: [{ quantity: 1, price_data: { unit_amount: 999, currency: "usd" } }] });
  // Held, not charged, and only by methods that can be held.
  expect(body).toMatchObject({ payment_intent_data: { capture_method: "manual" }, allowed_payment_method_types: ["card"] });
  expect(body.success_url).toContain(`purchase=${row.id}`);
  expect(options.idempotencyKey).toBe(`domain-purchase-${row.id}`);
  expect(await startDomainPurchase(request, context())).toEqual(result);
  expect(sessionsCreate).toHaveBeenCalledTimes(1);
  await expect(startDomainPurchase({ ...request, contact: { ...contact, email: "other@example.com" } }, context())).rejects.toMatchObject({ status: 409 });
});
it("rejects missing consent, invalid contact, changed quotes and foreign products before payment", async () => {
  for (const changed of [{ acceptTerms: false }, { contact: { ...contact, country: "ZZ" } }, { expectedPrice: 1 }, { productId: "foreign" }]) {
    await expect(startDomainPurchase({ ...input(), ...changed }, context())).rejects.toThrow();
  }
  expect(sessionsCreate).not.toHaveBeenCalled(); expect(state.domain_purchases).toHaveLength(0);
});
it("does not fulfil from a status read; verified payment and reconciliation complete a simulated registration", async () => {
  const { row, session } = await checkout();
  state.sessions.set(String(session.id), paid(session));
  expect(await domainPurchaseStatus(row.id, context())).toMatchObject({ status: "checkout_pending", paymentStatus: "held" });
  expect(rpc).not.toHaveBeenCalled();
  const result = await domainPurchaseStatus(row.id, context(), true);
  expect(result).toMatchObject({ status: "registered", paymentStatus: "paid", connectionStatus: "simulation", sandbox: true });
  expect(result).not.toHaveProperty("contact"); expect(result).not.toHaveProperty("stripe_payment_intent_id");
  expect(state.store_domains).toHaveLength(0); expect(state.orders).toHaveLength(0); expect(sendEmail).not.toHaveBeenCalled();
  expect(vi.mocked(fetch).mock.calls.every(([url]) => !String(url).includes("/buy"))).toBe(true);
});
it("processes repeated signed webhooks once without merchandise fulfillment", async () => {
  const { session } = await checkout();
  const event = paid(session);
  expect((await webhook(event)).status).toBe(200);
  expect((await webhook(event)).status).toBe(200);
  expect(state.domain_purchases[0].status).toBe("registered");
  expect(rpc.mock.calls.filter(([name]) => name === "claim_domain_registration")).toHaveLength(1);
  expect(intentsCapture).toHaveBeenCalledTimes(1); expect(state.domain_purchases[0].payment_captured_at).toBeTruthy();
  expect(state.orders).toHaveLength(0); expect(sendEmail).not.toHaveBeenCalled();
});
it("recovers a lost checkout binding from the signed matching paid session", async () => {
  const { session } = await checkout();
  state.domain_purchases[0].stripe_session_id = null;
  expect((await webhook(paid(session))).status).toBe(200);
  expect(state.domain_purchases[0]).toMatchObject({ status: "registered", stripe_session_id: session.id });
});
it("rejects a paid event with a changed amount and leaves the purchase unpaid", async () => {
  const { session } = await checkout();
  expect((await webhook({ ...paid(session), amount_total: 1 })).status).toBe(500);
  expect(state.domain_purchases[0].status).toBe("checkout_pending"); expect(refundsCreate).not.toHaveBeenCalled();
});
it("closes a failed asynchronous payment without attempting domain registration or a refund", async () => {
  const { row, session } = await checkout();
  const response = await webhook({ ...session, status: "complete" }, "checkout.session.async_payment_failed");
  expect(response.status).toBe(200);
  expect(await domainPurchaseStatus(row.id, context())).toMatchObject({ status: "expired", paymentStatus: "failed", failure: "Payment failed. No domain registration was attempted." });
  expect(rpc).not.toHaveBeenCalled(); expect(refundsCreate).not.toHaveBeenCalled();
});
it("releases the hold once when a simulated registration fails, and never charges or refunds", async () => {
  const { session } = await checkout("failure");
  await webhook(paid(session)); await webhook(paid(session));
  expect(state.domain_purchases[0]).toMatchObject({ status: "refunded", refund_kind: "released", stripe_refund_id: null });
  expect(intentsCancel).toHaveBeenCalledTimes(1); expect(intentsCapture).not.toHaveBeenCalled(); expect(refundsCreate).not.toHaveBeenCalled();
});
it("retains an uncertain registrar outcome without retrying the purchase or refunding blindly", async () => {
  const { row, session } = await checkout("uncertain");
  await webhook(paid(session));
  expect(state.domain_purchases[0].status).toBe("registration_unknown");
  await domainPurchaseStatus(row.id, context(), true);
  expect(rpc.mock.calls.filter(([name]) => name === "claim_domain_registration")).toHaveLength(1);
  expect(refundsCreate).not.toHaveBeenCalled();
});
it("keeps an old charged purchase's refund timeout pending and retries with the same Stripe idempotency key", async () => {
  const { session } = await checkout("failure");
  state.domain_purchases[0].capture_method = "automatic";
  refundsCreate.mockRejectedValueOnce(new Error("timeout"));
  await webhook({ ...paid(session), payment_status: "paid" });
  expect(state.domain_purchases[0].status).toBe("refund_pending");
  await advanceDomainPurchase(state.domain_purchases[0]);
  expect(state.domain_purchases[0].status).toBe("refunded");
  expect(refundsCreate.mock.calls[0][1].idempotencyKey).toBe(refundsCreate.mock.calls[1][1].idempotencyKey);
});
it("bounds an unanswered live registration and preserves uncertainty without another buy or refund", async () => {
  const { row, session } = await checkout();
  row.status = "paid"; row.stripe_payment_intent_id = "pi_live_budget_fixture";
  row.livemode = true; row.simulation_scenario = null; row.origin = "https://delivery.example.com";
  stubDevelopment({ VERCEL: "1", VERCEL_ENV: "production", DEPLOYMENT_ENV: "production", APP_URL: row.origin,
    SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: fakeSupabaseKey("service_role"),
    STRIPE_SECRET_KEY: "sk_live_fixture", DOMAIN_PURCHASE_MODE: "live", DOMAIN_VERCEL_TOKEN: "provider-fixture", DOMAIN_VERCEL_TEAM_ID: "team-fixture" });
  state.sessions.set(String(session.id), { ...paid(session), livemode: true });
  vi.useFakeTimers();
  const timers = vi.spyOn(AbortSignal, "timeout").mockImplementation(ms => {
    const controller = new AbortController(); setTimeout(() => controller.abort(new DOMException("Timed out", "TimeoutError")), ms); return controller.signal;
  });
  vi.mocked(fetch).mockImplementation(async (url, options) => {
    if (String(url).endsWith("/search")) return Response.json({ results: [quote] });
    if (String(url).includes("/registrar/orders/")) return Response.json({}, { status: 404 });
    if (String(url).includes("/v5/")) return Response.json({});
    if (String(url).includes("/buy?")) return new Promise((_resolve, reject) => options?.signal?.addEventListener("abort", () => reject(options.signal?.reason), { once: true }));
    throw new Error("Unexpected provider request");
  });
  try {
    const pending = advanceDomainPurchase(row);
    await vi.advanceTimersByTimeAsync(12001);
    expect(await pending).toMatchObject({ status: "registration_unknown", failure_code: "registrar_timeout" });
    await advanceDomainPurchase(state.domain_purchases[0]);
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes("/buy?")).length).toBe(1);
    expect(refundsCreate).not.toHaveBeenCalled();
  } finally { timers.mockRestore(); vi.useRealTimers(); }
});
it("isolates status access by owner and payment environment", async () => {
  const { row } = await checkout();
  await expect(domainPurchaseStatus(row.id, { ...context(), ownerId: randomUUID() })).rejects.toMatchObject({ status: 404 });
  await expect(domainPurchaseStatus(row.id, { ...context(), livemode: true })).rejects.toMatchObject({ status: 404 });
  vi.stubEnv("VERCEL_TARGET_ENV", "production");
  expect(domainPurchaseMode()).toBeNull();
});
it("requires authentication and a same-origin POST before creating a checkout", async () => {
  login.token = null;
  expect((await GET(new Request(`http://localhost:3000/api/admin/domain-purchases?id=${randomUUID()}`))).status).toBe(401);
  const request = (origin: string) => new Request("http://localhost:3000/api/admin/domain-purchases", { method: "POST", headers: { origin, "Content-Type": "application/json" }, body: JSON.stringify(input()) });
  expect((await POST(request("http://localhost:3000"))).status).toBe(401);
  login.token = "owner-token";
  expect((await POST(request("https://other.example.com"))).status).toBe(403);
  expect(sessionsCreate).not.toHaveBeenCalled();
});
it("recovers checkout using the stored review rather than a new browser quote", async () => {
  const { row, result } = await checkout();
  const response = await POST(new Request("http://localhost:3000/api/admin/domain-purchases", { method: "POST", headers: { origin: "http://localhost:3000", "Content-Type": "application/json" }, body: JSON.stringify({ action: "resume_checkout", id: row.id, expectedPrice: 1, contact: { email: "tampered@example.com" } }) }));
  expect(response.status).toBe(200); expect(await response.json()).toEqual(result);
  expect(sessionsCreate).toHaveBeenCalledTimes(1);
});
