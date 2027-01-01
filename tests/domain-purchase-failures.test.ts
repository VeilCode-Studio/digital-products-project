import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { intentsCancel, intentsCapture, OWNER_ID, refundsCreate, refundsList, refundsRetrieve, resetFakes, seedProduct, sendEmail, sessionsCreate, sessionsRetrieve, state } from "./fakes";
import { fakeSupabaseKey, stubDevelopment } from "./env";
import { STORE_ID } from "../lib/store-config";
import { startDomainPurchase } from "../lib/domain-purchase-checkout";
import { domainPurchaseContext } from "../lib/domain-purchase-mode";
import { domainPurchaseHistory, domainPurchaseStatus } from "../lib/domain-purchase-status";
import { recoverDomainPurchases } from "../lib/domain-purchase-recovery";
import { domainSales, forgetChargeAccess } from "../lib/domain-sales";
import { cleanProviderMessage } from "../lib/domain-failure-log";
import { handleStripeWebhook } from "../lib/stripe-webhook";
import { DOMAIN_SALES_CLOSED } from "../lib/domain-purchase-text";

// A live purchase, from checkout to its end, against stand-ins for Vercel and Stripe. Whatever goes wrong, the merchant
// either has the domain and is charged once, or isn't charged at all, and can read which.

const ORIGIN = "https://delivery.example.com", HOST = "leadtokickoff.com", HOUR = 3600_000;
const contact = { firstName: "Amina", lastName: "Okello", email: "amina.private@example.com", phone: "+14155550123", address1: "123 Test Street", address2: "", city: "Kampala", state: "Central", zip: "94105", country: "US", companyName: "" };
type Reply = { status?: number; body?: unknown } | "timeout";
/** What Vercel answers. Each test changes the part it is about. */
let vercel: { search: { available: boolean | null; price: number }; buy: Reply; order: Reply; key: object; probe: Reply; owned: Reply };
const calls = (part: string) => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes(part));
const reply = (r: Reply) => { if (r === "timeout") throw new DOMException("Timed out", "TimeoutError"); return Response.json(r.body ?? {}, { status: r.status ?? 200 }); };
let errors: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  resetFakes(); forgetChargeAccess(); seedProduct({ id: "domain-product" });
  sendEmail.mockReset().mockResolvedValue({ data: { id: "email" }, error: null });
  errors = vi.spyOn(console, "error").mockImplementation(() => {});
  stubDevelopment({ VERCEL: "1", VERCEL_ENV: "production", DEPLOYMENT_ENV: "production", APP_URL: ORIGIN, SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: fakeSupabaseKey("service_role"),
    STRIPE_SECRET_KEY: "sk_live_fixture", DOMAIN_PURCHASE_MODE: "live", DOMAIN_PURCHASE_PREVIEW: "true", CUSTOM_DOMAINS_ENABLED: "true", DOMAIN_VERCEL_TOKEN: "vcp_secretkey", DOMAIN_VERCEL_TEAM_ID: "team_fixture", DOMAIN_VERCEL_PROJECT_ID: "prj_fixture" });
  vercel = { search: { available: true, price: 6.99 }, buy: { body: { orderId: "01JORDER" } }, key: { scopes: [{ type: "team", teamId: "team_fixture" }] }, probe: { status: 404, body: { code: "order_not_found" } }, owned: { status: 404 },
    order: { body: { orderId: "01JORDER", domains: [{ domainName: HOST, purchaseType: "purchase", years: 1, price: 6.99, status: "completed" }] } } };
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
    const url = String(input);
    if (url.includes("/contact-info/schema")) return Response.json({});
    if (url.endsWith("/search")) return Response.json({ results: [{ domain: HOST, available: vercel.search.available, years: 1, price: vercel.search.price, renewalPrice: 12.03 }] });
    if (url.includes("/availability")) return Response.json({ available: vercel.search.available });
    if (url.includes("/user/tokens/current")) return Response.json({ token: vercel.key });
    if (url.includes("/registrar/orders/01JGZZ")) return reply(vercel.probe);
    if (url.includes("/registrar/orders/")) return reply(vercel.order);
    if (url.includes("/v5/domains?")) return Response.json({ domains: [] });
    if (url.includes(`/v5/domains/${HOST}`)) return reply(vercel.owned);
    if (url.includes("/buy?")) return reply(vercel.buy);
    if (url.includes("/v9/projects/prj_fixture?")) return Response.json({ id: "prj_fixture" });
    return Response.json({}, { status: 500 });
  }));
  sessionsCreate.mockImplementation(async (body) => {
    const session = { id: "cs_live_domain", object: "checkout.session", status: "open", payment_status: "unpaid", livemode: true, mode: "payment", currency: "usd", amount_total: 999, amount_subtotal: 999,
      client_reference_id: body.client_reference_id, metadata: body.metadata, payment_intent: null, url: "https://checkout.stripe.com/c/pay/live" };
    state.sessions.set(session.id, session); return session;
  });
});
const context = () => domainPurchaseContext(OWNER_ID, STORE_ID);
const start = () => startDomainPurchase({ requestId: randomUUID(), productId: "domain-product", hostname: HOST, expectedPrice: 9.99, expectedRenewalPrice: 15.99, expectedYears: 1, renew: true, contact, acceptTerms: true }, context());
const row = () => state.domain_purchases[0];
/** The merchant finishes Stripe Checkout: their card is held, and Stripe tells us. */
async function pay() {
  const session = state.sessions.get("cs_live_domain")!;
  Object.assign(session, { status: "complete", payment_intent: "pi_live" });
  state.paymentIntents.set("pi_live", { id: "pi_live", status: "requires_capture", amount: 999, currency: "usd", metadata: { purchase_id: row().id } });
  sessionsRetrieve.mockResolvedValue(session);
  return notice();
}
const notice = () => handleStripeWebhook(new Request(`${ORIGIN}/api/webhooks/stripe`, { method: "POST", headers: { "stripe-signature": "verified-by-test-adapter" }, body: JSON.stringify({ type: "checkout.session.completed", livemode: true, data: { object: state.sessions.get("cs_live_domain") } }) }));
const later = (ms: number) => { const back = new Date(Date.now() - ms).toISOString(); Object.assign(row(), { updated_at: back, ...(row().submitted_at ? { submitted_at: back } : {}) }); };
const emails = () => sendEmail.mock.calls.map(([message]) => message as { to: string; subject: string; text: string });
const history = async () => (await domainPurchaseHistory(context()))[0];
function neverCharged() {
  expect(intentsCapture.mock.calls.filter(([id]) => id === "pi_live")).toHaveLength(0);
  expect(intentsCancel).toHaveBeenCalledTimes(1); expect(refundsCreate).not.toHaveBeenCalled();
  expect(row()).toMatchObject({ status: "refunded", refund_kind: "released", contact: null });
  const told = emails().filter((m) => m.subject.includes(HOST));
  expect(told).toHaveLength(1);
  expect(told[0].subject).toBe(`${HOST} wasn't registered, and you weren't charged`);
  expect(told[0].text).toContain("Your card was never charged. The $9.99 hold was released.");
}

it("charges the held card once, only after the registrar has registered the domain", async () => {
  await start(); await pay();
  expect(row()).toMatchObject({ status: "registration_pending", payment_captured_at: null });
  expect(intentsCapture.mock.calls.filter(([id]) => id === "pi_live")).toHaveLength(0);
  expect(await domainPurchaseStatus(row().id, context())).toMatchObject({ paymentStatus: "held", failure: null });
  expect(await domainPurchaseStatus(row().id, context(), true)).toMatchObject({ status: "registered", paymentStatus: "paid" });
  await notice(); await domainPurchaseStatus(row().id, context(), true);
  expect(intentsCapture.mock.calls.filter(([id]) => id === "pi_live")).toHaveLength(1);
  expect(calls("/buy?")).toHaveLength(1); expect(intentsCancel).not.toHaveBeenCalled(); expect(emails()).toHaveLength(0);
  expect(await domainPurchaseHistory(context())).toEqual([]);
});

describe("permission refused", () => {
  it("charges the merchant our price and orders at Vercel's, never with automatic renewal", async () => {
    await start(); await pay();
    expect(row()).toMatchObject({ amount: 999, registrar_amount: 699, renewal_amount: 1599, auto_renew: false });
    expect(sessionsCreate.mock.calls[0][0].line_items[0].price_data.unit_amount).toBe(999);
    const [, order] = calls("/buy?")[0];
    expect(JSON.parse(String(order?.body))).toMatchObject({ expectedPrice: 6.99, autoRenew: false });
  });
  it("never reaches payment with a key limited to one project, and closes sales for everyone", async () => {
    vercel.key = { scope: "project-only", projectId: "prj_fixture", scopes: [{ type: "team", teamId: "team_fixture" }] };
    await expect(start()).rejects.toMatchObject({ status: 503, message: DOMAIN_SALES_CLOSED });
    expect(sessionsCreate).not.toHaveBeenCalled(); expect(state.domain_purchases).toHaveLength(0);
    expect(state.integration_alerts).toEqual([expect.objectContaining({ provider: "domains", status: "failing", message: expect.stringContaining("limited to one project") })]);
    expect(emails()).toEqual([expect.objectContaining({ to: "owner@example.com", subject: "Action needed: PodStore stopped selling domains" })]);
    // The right key puts domains back on sale without anyone pressing anything.
    vercel.key = { scopes: [{ type: "team", teamId: "team_fixture" }] };
    await start(); expect(sessionsCreate).toHaveBeenCalledTimes(1);
    expect(state.integration_alerts[0]).toMatchObject({ status: "ok" });
  });
  it.each([
    ["a refused order lookup", () => { vercel.probe = { status: 403, body: { code: "not_authorized_for_scope", message: "Not authorized" } }; }],
    ["an expired key", () => { vercel.key = { expiresAt: Date.now() - 1000 }; }],
    ["another team's key", () => { vercel.key = { scopes: [{ type: "team", teamId: "team_other" }] }; }],
    ["a Stripe key that can't charge holds", () => { intentsCapture.mockRejectedValue(Object.assign(new Error("no"), { type: "StripePermissionError", statusCode: 403 })); }],
  ])("stops before payment for %s", async (_name, breakIt) => {
    breakIt();
    await expect(start()).rejects.toMatchObject({ message: DOMAIN_SALES_CLOSED });
    expect(sessionsCreate).not.toHaveBeenCalled(); expect((await domainSales()).open).toBe(false);
  });
  it("doesn't take a payment, or close sales, when Vercel can't be asked", async () => {
    vercel.probe = "timeout";
    await expect(start()).rejects.toMatchObject({ status: 503 });
    expect(sessionsCreate).not.toHaveBeenCalled(); expect(state.platform_settings).toHaveLength(0); expect(state.integration_alerts).toHaveLength(0);
  });
  it("releases the card, keeps the registrar's words, and stops sales when the order itself is refused", async () => {
    vercel.buy = { status: 403, body: { status: 403, code: "forbidden", message: `Not allowed for amina.private@example.com, ${contact.phone}, Okello using vcp_secretkey` } };
    await start(); expect((await pay()).status).toBe(200); await notice(); await notice();
    neverCharged(); expect(calls("/buy?")).toHaveLength(1);
    expect(row()).toMatchObject({ failure_code: "forbidden", failure_message: expect.stringMatching(/^Not allowed for \[removed\]/) });
    const written = JSON.stringify([row().failure_message, errors.mock.calls, state.integration_alerts, state.platform_settings, emails()]);
    expect(written).toContain("forbidden");
    for (const secret of ["amina", "Okello", "4155550123", "vcp_secretkey"]) expect(written).not.toContain(secret);
    expect(await history()).toMatchObject({ domain: HOST, amount: 999, label: "Not charged", reason: expect.stringContaining("PodStore's account"), retry: false });
    // The key looks fine to every check, so only the platform owner can reopen sales.
    await expect(start()).rejects.toMatchObject({ message: DOMAIN_SALES_CLOSED });
    await domainSales({ fresh: true }); expect((await domainSales()).open).toBe(false);
    expect((await domainSales({ owner: true })).open).toBe(true);
    expect(await history()).toMatchObject({ retry: true });
  });
  it("refuses an order paid while sales were closed, without asking the registrar", async () => {
    await start(); vercel.key = { projectId: "prj_fixture" };
    await pay(); neverCharged(); expect(calls("/buy?")).toHaveLength(0); expect(row().failure_code).toBe("project_key");
  });
});

it("releases the card when the domain is taken between search and payment", async () => {
  await start(); vercel.search = { available: false, price: 6.99 };
  await pay(); neverCharged(); expect(calls("/buy?")).toHaveLength(0);
  expect(await history()).toMatchObject({ reason: "Someone else registered this domain before we could.", retry: false });
  expect((await domainSales()).open).toBe(true);
});
it("releases the card when the price changes, before or during the order", async () => {
  await start(); vercel.search = { available: true, price: 7.49 };
  await pay(); neverCharged(); expect(calls("/buy?")).toHaveLength(0);
  expect(await history()).toMatchObject({ reason: "The price changed before the domain could be registered.", retry: true });
});
it("treats the registrar's own price refusal the same way", async () => {
  await start(); vercel.buy = { status: 400, body: { code: "expected_price_mismatch", message: "Expected 6.99" } };
  await pay(); neverCharged(); expect(await history()).toMatchObject({ reason: "The price changed before the domain could be registered." });
  expect((await domainSales()).open).toBe(true);
});

describe("registrar timeout", () => {
  beforeEach(async () => { vercel.buy = "timeout"; await start(); await pay(); });
  it("holds the card while it isn't known, then releases it once the domain clearly wasn't bought", async () => {
    expect(row()).toMatchObject({ status: "registration_unknown", failure_code: "registrar_timeout" });
    later(10 * 60_000); await recoverDomainPurchases();
    expect(row().status).toBe("registration_unknown"); expect(intentsCancel).not.toHaveBeenCalled();
    expect(await history()).toMatchObject({ label: "Being checked", tone: "waiting", retry: false });
    later(2 * HOUR); await recoverDomainPurchases(); await recoverDomainPurchases();
    neverCharged(); expect(calls("/buy?")).toHaveLength(1);
  });
  it("gives the merchant the domain, and charges once, when the order had gone through", async () => {
    vercel.owned = { body: { domain: { name: HOST, boughtAt: Date.now() } } };
    later(10 * 60_000); await recoverDomainPurchases(); await recoverDomainPurchases();
    expect(row()).toMatchObject({ status: "registered", failure_code: null }); expect(row().payment_captured_at).toBeTruthy();
    expect(intentsCapture.mock.calls.filter(([id]) => id === "pi_live")).toHaveLength(1); expect(intentsCancel).not.toHaveBeenCalled(); expect(calls("/buy?")).toHaveLength(1);
  });
});

it("releases the card when an accepted order fails later", async () => {
  await start(); await pay();
  vercel.order = { body: { orderId: "01JORDER", domains: [{ domainName: HOST, purchaseType: "purchase", years: 1, price: 6.99, status: "failed", error: { code: "registry_refused", message: "No" } }] } };
  later(5 * 60_000); await recoverDomainPurchases();
  neverCharged(); expect(row()).toMatchObject({ failure_code: "registry_refused" });
});
it("charges on day 5 of a slow order so the hold isn't lost, and refunds once if it then fails", async () => {
  await start(); await pay();
  const order = (status: string) => { vercel.order = { body: { orderId: "01JORDER", domains: [{ domainName: HOST, purchaseType: "purchase", years: 1, price: 6.99, status }] } }; };
  order("pending"); later(4 * 24 * HOUR); await recoverDomainPurchases(); expect(row().payment_captured_at).toBeNull();
  later(5 * 24 * HOUR + 60_000); await recoverDomainPurchases(); expect(row().payment_captured_at).toBeTruthy();
  order("failed"); later(5 * 24 * HOUR + 60_000);
  refundsCreate.mockResolvedValue({ id: "re_live", amount: 999, payment_intent: "pi_live", status: "succeeded", destination_details: { type: "card", card: { type: "refund", reference_status: "pending" } } });
  await recoverDomainPurchases(); await notice();
  expect(refundsCreate).toHaveBeenCalledTimes(1); expect(intentsCancel).not.toHaveBeenCalled();
  expect(row()).toMatchObject({ status: "refunded", refund_kind: "refunded" });
  expect(await history()).toMatchObject({ label: "Refunded", detail: "A $9.99 credit arrives in 5 to 10 business days.", reference: null });
  // The bank's reference comes days later.
  refundsRetrieve.mockResolvedValue({ id: "re_live", destination_details: { type: "card", card: { type: "refund", reference: "74627888888888888888888", reference_status: "available" } } });
  later(7 * HOUR); await recoverDomainPurchases();
  expect(await history()).toMatchObject({ reference: "74627888888888888888888" });
});
it("alerts the platform owner when a registered domain couldn't be charged", async () => {
  await start(); await pay();
  intentsCapture.mockRejectedValue(new Error("network")); later(5 * 60_000); await recoverDomainPurchases();
  expect(row()).toMatchObject({ status: "registered", payment_error: "charge_not_confirmed" });
  expect(state.integration_alerts).toContainEqual(expect.objectContaining({ provider: "domain_orders", status: "failing", message: expect.stringContaining(HOST) }));
  expect(await domainPurchaseStatus(row().id, context())).toMatchObject({ paymentStatus: "unpaid" });
});

it("explains a purchase from before holds: a reversal, emailed once", async () => {
  await start();
  Object.assign(row(), { status: "refunded", capture_method: "automatic", failure_code: "registrar_403", stripe_payment_intent_id: "pi_old", stripe_refund_id: "re_old", contact: null, returned_at: new Date(Date.now() - 2 * HOUR).toISOString() });
  refundsRetrieve.mockResolvedValue({ id: "re_old", destination_details: { type: "card", card: { type: "reversal", reference_status: "pending" } } });
  for (let i = 0; i < 3; i++) { later(HOUR); await recoverDomainPurchases(); }
  expect(await history()).toMatchObject({ label: "Reversed", detail: "The $9.99 charge disappears from your statement. There is no separate credit to look for.", reason: expect.stringContaining("PodStore's account"), retry: true });
  expect(emails()).toHaveLength(1); expect(emails()[0].text).toContain("disappears from your statement");
  expect(refundsCreate).not.toHaveBeenCalled(); expect(refundsList).not.toHaveBeenCalled();
});
it("shows a purchase to nobody but the merchant who made it", async () => {
  await start(); await pay(); expect(await domainPurchaseHistory(context())).toHaveLength(1);
  expect(await domainPurchaseHistory({ ...context(), ownerId: randomUUID() })).toEqual([]);
  expect(await domainPurchaseHistory({ ...context(), storeId: randomUUID() })).toEqual([]);
  expect(JSON.stringify(await domainPurchaseHistory(context()))).not.toContain("amina");
});
it("leaves the result to the first notice when the same one arrives while Stripe is still charging", async () => {
  await start(); await pay();
  intentsCapture.mockRejectedValue(Object.assign(new Error("Another request is in progress"), { code: "idempotency_key_in_use" })); errors.mockClear();
  later(5 * 60_000); await recoverDomainPurchases();
  expect(row()).toMatchObject({ status: "registered", payment_error: null }); expect(errors).not.toHaveBeenCalledWith("Domain purchase problem", expect.anything());
});
it("cleans keys and personal details out of a provider's message", () => {
  expect(cleanProviderMessage("Bearer abc123 for a@b.co at 123 Test Street, call +1 (415) 555-0123", contact)).toBe("[removed] for [removed] at [removed], call [removed]");
  expect(cleanProviderMessage({ message: "x" })).toBeNull(); expect(cleanProviderMessage("x ".repeat(400))!.length).toBeLessThanOrEqual(280);
});
