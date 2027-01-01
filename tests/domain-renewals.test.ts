import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { intentsCancel, intentsCapture, OWNER_ID, refundsCreate, resetFakes, seedProduct, sendEmail, sessionsCreate, sessionsRetrieve, state } from "./fakes";
import { fakeSupabaseKey, stubDevelopment } from "./env";
import { STORE_ID } from "../lib/store-config";
import { domainPurchaseContext } from "../lib/domain-purchase-mode";
import { domainRenewalQuote, startDomainRenewal } from "../lib/domain-renewal";
import { domainPurchaseHistory, domainPurchaseStatus } from "../lib/domain-purchase-status";
import { recoverDomainPurchases } from "../lib/domain-purchase-recovery";
import { ownedDomains, sendDomainReminders } from "../lib/domain-expiry";
import { addYears, canRenew, DAY, dueReminder } from "../lib/domain-renewal-rules";
import { forgetChargeAccess } from "../lib/domain-sales";
import { handleStripeWebhook } from "../lib/stripe-webhook";
import type { DomainPurchase } from "../lib/domain-purchase.types";

// Renewing a domain that was bought here, in live mode, against stand-ins for Vercel and Stripe. The merchant either has
// another year and is charged once, or isn't charged.

const ORIGIN = "https://delivery.example.com", HOST = "leadtokickoff.com", HOUR = 3600_000;
type Reply = { status?: number; body?: unknown } | "timeout";
let limited = false;
let vercel: { expires: string | null; owned: number; renewal: number; renew: Reply; order: string };
const calls = (part: string) => vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes(part));
const ahead = (days: number) => new Date(Date.now() + days * DAY).toISOString();

function own(expires: string, more: Partial<DomainPurchase> = {}) {
  const row = { id: randomUUID(), store_id: STORE_ID, owner_user_id: OWNER_ID, product_id: "domain-product", storefront_id: null, hostname: HOST, origin: ORIGIN, livemode: true, amount: 1499, registrar_amount: 1190, renewal_amount: 1499,
    currency: "usd", years: 1, auto_renew: false, request_hash: "a".repeat(64), contact: null, status: "registered", kind: "registration", renews_from: null, expires_at: expires, expiry_notice: null, stripe_session_id: "cs_live_first", stripe_payment_intent_id: "pi_first",
    registrar_order_id: "01JFIRST", stripe_refund_id: null, failure_code: null, failure_message: null, payment_error: null, refund_kind: null, refund_reference: null, returned_at: null, failure_emailed_at: null, capture_method: "manual",
    payment_captured_at: addYears(expires, -1), submitted_at: addYears(expires, -1), registered_at: addYears(expires, -1), created_at: addYears(expires, -1), updated_at: addYears(expires, -1), simulation_scenario: null, terms_version: "v", ...more } as DomainPurchase;
  state.domain_purchases.push(row); vercel.expires = expires;
  return row;
}
beforeEach(() => {
  limited = false; resetFakes(); forgetChargeAccess(); seedProduct({ id: "domain-product" });
  sendEmail.mockReset().mockResolvedValue({ data: { id: "email" }, error: null });
  vi.spyOn(console, "error").mockImplementation(() => {});
  stubDevelopment({ VERCEL: "1", VERCEL_ENV: "production", DEPLOYMENT_ENV: "production", APP_URL: ORIGIN, SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: fakeSupabaseKey("service_role"),
    STRIPE_SECRET_KEY: "sk_live_fixture", DOMAIN_PURCHASE_MODE: "live", DOMAIN_PURCHASE_PREVIEW: "true", CUSTOM_DOMAINS_ENABLED: "true", DOMAIN_VERCEL_TOKEN: "vcp_secretkey", DOMAIN_VERCEL_TEAM_ID: "team_fixture", DOMAIN_VERCEL_PROJECT_ID: "prj_fixture" });
  vercel = { expires: null, owned: 200, renewal: 11.9, renew: { body: { orderId: "01JRENEW" } }, order: "completed" };
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
    const url = String(input);
    if (limited && (url.includes("/user/tokens/current") || url.includes("/registrar/orders/"))) return Response.json({ error: { code: "forbidden" } }, { status: 403 });
    if (url.endsWith(`/domains/${HOST}/price`)) return Response.json({ years: 1, purchasePrice: null, renewalPrice: vercel.renewal, transferPrice: 11.9 });
    if (url.includes("/user/tokens/current")) return Response.json({ token: { scopes: [{ type: "team", teamId: "team_fixture" }] } });
    if (url.includes("/registrar/orders/01JGZZ")) return Response.json({ code: "order_not_found" }, { status: 404 });
    if (url.includes("/registrar/orders/")) return Response.json({ orderId: "01JRENEW", domains: [{ domainName: HOST, purchaseType: "renewal", years: 1, price: 11.9, status: vercel.order }] });
    if (url.includes("/v5/domains?")) return Response.json({ domains: [] });
    if (url.includes(`/v5/domains/${HOST}`)) return Response.json(vercel.owned === 200 ? { domain: { name: HOST, expiresAt: vercel.expires && Date.parse(vercel.expires) } } : {}, { status: vercel.owned });
    if (url.includes("/renew?")) { if (vercel.renew === "timeout") throw new DOMException("Timed out", "TimeoutError"); return Response.json(vercel.renew.body ?? {}, { status: vercel.renew.status ?? 200 }); }
    return Response.json({}, { status: 500 });
  }));
  sessionsCreate.mockImplementation(async (body) => {
    const session = { id: "cs_live_renew", object: "checkout.session", status: "open", payment_status: "unpaid", livemode: true, mode: "payment", currency: "usd", amount_total: 1499, amount_subtotal: 1499,
      client_reference_id: body.client_reference_id, metadata: body.metadata, payment_intent: null, url: "https://checkout.stripe.com/c/pay/live" };
    state.sessions.set(session.id, session); return session;
  });
  sessionsRetrieve.mockImplementation(async (id) => state.sessions.get(String(id)) as never);
});
const context = (owner = OWNER_ID) => domainPurchaseContext(owner, STORE_ID);
const renewal = () => state.domain_purchases.find((row) => row.kind === "renewal")!;
const owned = () => state.domain_purchases.find((row) => row.kind === "registration")!;
async function start(more: object = {}) {
  const quote = await domainRenewalQuote(HOST, context());
  return startDomainRenewal({ requestId: randomUUID(), hostname: HOST, expectedPrice: quote.price, expectedYears: quote.years, expectedExpiry: quote.expires, acceptTerms: true, ...more }, context());
}
const notice = () => handleStripeWebhook(new Request(`${ORIGIN}/api/webhooks/stripe`, { method: "POST", headers: { "stripe-signature": "verified-by-test-adapter" }, body: JSON.stringify({ type: "checkout.session.completed", livemode: true, data: { object: state.sessions.get("cs_live_renew") } }) }));
async function pay() {
  Object.assign(state.sessions.get("cs_live_renew")!, { status: "complete", payment_intent: "pi_live" });
  state.paymentIntents.set("pi_live", { id: "pi_live", status: "requires_capture", amount: 1499, currency: "usd", metadata: { purchase_id: renewal().id } });
  await notice();
}
const later = (ms: number) => { const back = new Date(Date.now() - ms).toISOString(); Object.assign(renewal(), { updated_at: back, ...(renewal().submitted_at ? { submitted_at: back } : {}) }); };
const captures = () => intentsCapture.mock.calls.filter(([id]) => id === "pi_live");
const mails = () => sendEmail.mock.calls.map(([message]) => message as { to: string; subject: string; text: string });
function neverCharged() {
  expect(captures()).toHaveLength(0); expect(intentsCancel).toHaveBeenCalledTimes(1); expect(refundsCreate).not.toHaveBeenCalled();
  expect(renewal()).toMatchObject({ status: "refunded", refund_kind: "released" });
  const told = mails().filter((m) => m.subject === `${HOST} wasn't renewed, and you weren't charged`);
  expect(told).toHaveLength(1);
}

describe("paid renewal", () => {
  it("charges once after the registrar renews, and moves the expiry date a year", async () => {
    const expires = ahead(20); own(expires);
    expect(await domainRenewalQuote(HOST, context())).toEqual({ domain: HOST, expires, until: addYears(expires, 1), years: 1, price: 14.99 });
    await start();
    expect(sessionsCreate.mock.calls[0][0]).toMatchObject({ payment_intent_data: { capture_method: "manual" }, line_items: [{ price_data: { unit_amount: 1499, product_data: { name: `${HOST}: domain renewal` } } }] });
    await pay(); expect(captures()).toHaveLength(0); await notice();
    const [, order] = calls("/renew?")[0];
    expect(JSON.parse(String(order?.body))).toEqual({ years: 1, expectedPrice: 11.9 });
    later(5 * 60_000); await recoverDomainPurchases(); await recoverDomainPurchases(); await notice();
    expect(calls("/renew?")).toHaveLength(1); expect(calls("/buy?")).toHaveLength(0); expect(captures()).toHaveLength(1);
    expect(renewal()).toMatchObject({ status: "registered", registrar_amount: 1190 }); expect(renewal().payment_captured_at).toBeTruthy();
    expect(owned().expires_at).toBe(addYears(expires, 1));
    expect(await domainPurchaseStatus(renewal().id, context())).toMatchObject({ renewal: true, status: "registered", paymentStatus: "paid", until: addYears(expires, 1) });
    vercel.expires = addYears(expires, 1);
    await expect(domainRenewalQuote(HOST, context())).rejects.toMatchObject({ status: 409 });
  });
  it("isn't charged when the registrar refuses, and can be tried again", async () => {
    own(ahead(20)); vercel.renew = { status: 400, body: { code: "domain_not_available", message: "No" } };
    await start(); await pay(); neverCharged();
    expect((await domainPurchaseHistory(context()))[0]).toMatchObject({ renewal: true, label: "Not charged", reason: "The registrar couldn't renew this domain.", retry: true });
  });
  it("isn't charged when the price changed, or the domain was renewed elsewhere in the meantime", async () => {
    own(ahead(20)); await start(); vercel.renewal = 13.5; await pay(); neverCharged(); expect(calls("/renew?")).toHaveLength(0);
  });
  it("doesn't pay for a second year when it was already renewed", async () => {
    const expires = ahead(20); own(expires); await start(); vercel.expires = addYears(expires, 1); await pay();
    neverCharged(); expect(calls("/renew?")).toHaveLength(0);
    expect((await domainPurchaseHistory(context()))[0]).toMatchObject({ reason: expect.stringContaining("already been renewed"), retry: false });
  });
  it("finds out after a timeout from the expiry date, and never orders twice", async () => {
    const expires = ahead(20); own(expires); vercel.renew = "timeout"; await start(); await pay();
    expect(renewal().status).toBe("registration_unknown");
    later(2 * HOUR); await recoverDomainPurchases(); expect(renewal().status).toBe("registration_unknown"); expect(intentsCancel).not.toHaveBeenCalled();
    vercel.expires = addYears(expires, 1); later(3 * HOUR); await recoverDomainPurchases();
    expect(renewal().status).toBe("registered"); expect(captures()).toHaveLength(1); expect(calls("/renew?")).toHaveLength(1);
  });
  it("lets the card go a day after a timeout when the date never moved", async () => {
    own(ahead(20)); vercel.renew = "timeout"; await start(); await pay();
    later(25 * HOUR); await recoverDomainPurchases(); await recoverDomainPurchases(); neverCharged(); expect(calls("/renew?")).toHaveLength(1);
  });
  it("opens the same checkout again instead of starting a second one", async () => {
    own(ahead(20)); const first = await start(); expect(await start()).toEqual(first);
    expect(sessionsCreate).toHaveBeenCalledTimes(1); expect(state.domain_purchases.filter((row) => row.kind === "renewal")).toHaveLength(1);
  });
  it("never opens a checkout while our registrar account can't order", async () => {
    own(ahead(20)); limited = true;
    await expect(start()).rejects.toMatchObject({ status: 503 }); expect(sessionsCreate).not.toHaveBeenCalled();
    expect(state.domain_purchases.filter((row) => row.kind === "renewal")).toHaveLength(0);
  });
  it("only renews the workspace's own domains, in time, at today's price and with consent", async () => {
    await expect(domainRenewalQuote(HOST, context())).rejects.toMatchObject({ status: 404 });
    own(ahead(200)); await expect(domainRenewalQuote(HOST, context())).rejects.toThrow(/You can renew it from/);
    vercel.expires = ahead(20);
    await expect(domainRenewalQuote(HOST, context("11111111-1111-4111-8111-111111111111"))).rejects.toMatchObject({ status: 404 });
    await expect(start({ expectedPrice: 1 })).rejects.toMatchObject({ status: 409 });
    await expect(start({ acceptTerms: false })).rejects.toMatchObject({ status: 400 });
    vercel.owned = 404; await expect(domainRenewalQuote(HOST, context())).rejects.toMatchObject({ status: 409 });
    vercel.owned = 500; await expect(domainRenewalQuote(HOST, context())).rejects.toMatchObject({ status: 503 });
    expect(sessionsCreate).not.toHaveBeenCalled();
  });
});

describe("reminders", () => {
  it("sends each step once, with today's price and a link that opens the renewal", async () => {
    const row = own(ahead(29)), now = Date.now();
    for (const days of [0, 0, 1, 16, 23, 28.5, 30, 31]) await sendDomainReminders(now + days * DAY);
    expect(mails().map((m) => m.subject)).toEqual([`${HOST} expires in 29 days`, `${HOST} expires in 13 days`, `${HOST} expires in 6 days`, `${HOST} expires tomorrow`, `${HOST} has expired`]);
    expect(mails()[0].text).toContain("Renewing costs $14.99."); expect(mails()[0].text).toContain(`${ORIGIN}/admin/domains?renew=${HOST}`);
    expect(row.expiry_notice).toContain(":expired");
  });
  it("says nothing once it was renewed, moved away, or while a renewal is under way", async () => {
    const expires = ahead(6), row = own(expires);
    vercel.expires = addYears(expires, 1); await sendDomainReminders(); expect(row.expires_at).toBe(addYears(expires, 1));
    row.expires_at = expires; vercel.expires = expires; vercel.owned = 404; await sendDomainReminders();
    vercel.owned = 200; await start(); await pay(); await sendDomainReminders();
    expect(mails()).toHaveLength(0);
  });
  it("tries again when an email couldn't be sent", async () => {
    own(ahead(6)); sendEmail.mockResolvedValueOnce({ data: null, error: { message: "down" } });
    expect(await sendDomainReminders()).toEqual({ sent: 0 }); expect(await sendDomainReminders()).toEqual({ sent: 1 }); expect(await sendDomainReminders()).toEqual({ sent: 0 });
  });
  it("still reminds from the saved date when Vercel can't answer", async () => {
    own(ahead(6)); vercel.owned = 500; expect(await sendDomainReminders()).toEqual({ sent: 1 });
  });
});

it("knows when renewing is open and which reminder is due", () => {
  const now = Date.parse("2027-06-01T12:00:00Z"), at = (days: number) => new Date(now + days * DAY).toISOString();
  expect([91, 90, 1, -30, -31].map((d) => canRenew(at(d), now))).toEqual([false, true, true, true, false]);
  expect([31, 30, 14.5, 14, 7, 1, 0, -6, -8].map((d) => dueReminder(at(d), now))).toEqual([null, "30", "30", "14", "7", "1", "expired", "expired", null]);
});
it("lists a domain once, with its renewed date", async () => {
  own(ahead(300)); own(ahead(20), { created_at: "2020-01-01T00:00:00.000Z", stripe_session_id: "x" });
  const list = await ownedDomains(context()); expect(list).toHaveLength(1); expect(list[0]).toMatchObject({ hostname: HOST, renewing: false });
});
