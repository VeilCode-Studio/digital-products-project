import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { resetFakes, seedOrder, sendBatch, sendEmail, state } from "./fakes";

const jar = vi.hoisted(() => new Map<string, string>());
// Outside a real request, run `after` work straight away so its effects can be checked.
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: (task: () => unknown) => { void task(); } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: vi.fn(), delete: vi.fn() }) }));

import { POST as campaignsRoute } from "../app/api/admin/campaigns/route";
import { POST as affiliatesRoute } from "../app/api/admin/affiliates/route";
import { GET as viaRedirect } from "../app/via/[code]/route";
import { POST as viaApi } from "../app/api/via/route";
import { GET as restoreRoute } from "../app/api/cart/restore/route";
import { buildCampaignEmail, parseCampaign } from "../lib/campaigns";
import { affiliateFromCookie, commissionOn, goodsSold, listAffiliates, tagCheckoutAffiliate } from "../lib/affiliates";
import { buildReminderEmail, handleExpiredCart, reminderEmail } from "../lib/bag-reminders";
import { parseStoreSite, starterSite } from "../lib/store-site";
import { siteDomainPath } from "../lib/site-domain-rules";
import { domainPath } from "../lib/domain-rules";
import { FEATURE_LOG } from "../lib/feature-log";
import { STORE_ID } from "../lib/store-config";
import type { Checkout } from "../lib/catalog.types";

const ORIGIN = "https://delivery.example.com";
const json = (route: (req: Request) => Promise<Response>, path: string) => (body: unknown) =>
  route(new Request(`${ORIGIN}${path}`, { method: "POST", headers: { "Content-Type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) }));
const campaigns = json(campaignsRoute, "/api/admin/campaigns");
const affiliates = json(affiliatesRoute, "/api/admin/affiliates");

function subscriber(email: string, overrides: Record<string, unknown> = {}) {
  const row = { id: randomUUID(), store_id: STORE_ID, email, marketing_consent: true, unsubscribed_at: null, unsubscribe_token: `tok${randomUUID().replace(/-/g, "")}`, created_at: new Date().toISOString(), ...overrides };
  state.subscribers.push(row);
  return row;
}

beforeEach(() => {
  resetFakes();
  jar.clear();
  jar.set("veilcode_owner", "owner-token");
  // These features are apps (lib/apps.ts); the workspace has them installed.
  state.workspace_apps.push({ store_id: STORE_ID, app_key: "affiliates" });
  state.workspace_apps.push({ store_id: STORE_ID, app_key: "order_bump" });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("email campaigns", () => {
  it("validates drafts and escapes what the owner writes", () => {
    expect(() => parseCampaign({ subject: "", body: "x" })).toThrow("subject");
    expect(() => parseCampaign({ subject: "Hi", body: "x", buttonLabel: "Shop" })).toThrow("both a label and a link");
    expect(() => parseCampaign({ subject: "Hi", body: "x", buttonLabel: "Shop", buttonUrl: "http://plain.example" })).toThrow("https://");
    const email = buildCampaignEmail({ subject: "New", body: "Hello <b>you</b>\n\nSecond", button_label: "Shop", button_url: "https://shop.example/?a=1&b=2" }, "Avelune", "https://u.example/x");
    expect(email.html).toContain("Hello &lt;b&gt;you&lt;/b&gt;");
    expect(email.html).toContain("https://shop.example/?a=1&amp;b=2");
    expect(email.html.match(/<p>/g)?.length).toBe(2);
    // The button's colour sits on a table cell, so inboxes that drop link padding still show a button.
    expect(email.html).toMatch(/<td align="center" bgcolor="#111111"[^>]*><a href="https:\/\/shop\.example\/\?a=1&amp;b=2"[^>]*>Shop<\/a><\/td>/);
    expect(email.text).toContain("Unsubscribe: https://u.example/x");
  });

  it("sends a test to the owner, then reaches each consenting subscriber exactly once", async () => {
    const yes1 = subscriber("a@example.com"), yes2 = subscriber("b@example.com");
    subscriber("c@example.com", { marketing_consent: false });
    subscriber("d@example.com", { unsubscribed_at: new Date().toISOString() });
    const saved = await campaigns({ action: "save", subject: "Our new serum", body: "It's here." });
    expect(saved.status).toBe(200);
    const { campaign } = await saved.json();

    expect((await campaigns({ action: "test", id: campaign.id })).status).toBe(200);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0]).toMatchObject({ to: "owner@example.com", subject: "[Test] Our new serum" });

    const sent = await campaigns({ action: "send", id: campaign.id });
    expect(await sent.json()).toMatchObject({ sentNow: 2, total: 2, remaining: 0 });
    expect(sendBatch).toHaveBeenCalledTimes(1);
    const batch = sendBatch.mock.calls[0][0] as { to: string; text: string; headers: Record<string, string> }[];
    expect(batch.map((m) => m.to).sort()).toEqual(["a@example.com", "b@example.com"]);
    expect(batch[0].headers["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(batch.find((m) => m.to === "a@example.com")!.text).toContain(`token=${yes1.unsubscribe_token}`);
    expect(state.email_campaign_sends.map((s) => s.subscriber_id).sort()).toEqual([yes1.id, yes2.id].sort());
    expect(state.email_campaigns[0]).toMatchObject({ status: "sent", sent_count: 2, recipients: 2 });

    // Sent campaigns can't be sent, edited or deleted again.
    expect((await campaigns({ action: "send", id: campaign.id })).status).toBe(409);
    expect((await campaigns({ action: "save", id: campaign.id, subject: "Changed", body: "x" })).status).toBe(409);
    expect((await campaigns({ action: "delete", id: campaign.id })).status).toBe(409);
    expect(sendBatch).toHaveBeenCalledTimes(1);
  });

  it("only sends to people who haven't had it when a send is resumed", async () => {
    const first = subscriber("a@example.com");
    subscriber("b@example.com");
    const { campaign } = await (await campaigns({ action: "save", subject: "Restock", body: "Back in stock." })).json();
    state.email_campaign_sends.push({ campaign_id: campaign.id, subscriber_id: first.id, sent_at: new Date().toISOString() });
    state.email_campaigns[0].status = "sending";
    const result = await (await campaigns({ action: "send", id: campaign.id })).json();
    expect(result).toMatchObject({ sentNow: 1, total: 2, remaining: 0 });
    expect((sendBatch.mock.calls[0][0] as { to: string }[]).map((m) => m.to)).toEqual(["b@example.com"]);
  });

  it("refuses to send when nobody has agreed to emails, and keeps drafts editable", async () => {
    subscriber("c@example.com", { marketing_consent: false });
    const { campaign } = await (await campaigns({ action: "save", subject: "Hi", body: "Hello" })).json();
    expect((await campaigns({ action: "send", id: campaign.id })).status).toBe(409);
    expect((await campaigns({ action: "save", id: campaign.id, subject: "Hi again", body: "Hello" })).status).toBe(200);
    expect(state.email_campaigns[0].subject).toBe("Hi again");
    expect((await campaigns({ action: "delete", id: campaign.id })).status).toBe(200);
    expect(state.email_campaigns).toHaveLength(0);
  });
});

describe("affiliates", () => {
  it("works out commission after refunds and reads the cookie strictly", () => {
    expect(commissionOn(4000, 15)).toBe(600);
    expect(goodsSold({ amount_total: 1000, tax_amount: null, refunded_amount: 2000 })).toBe(0);
    expect(affiliateFromCookie("a=1; pod_via=maya-lopez; b=2")).toBe("maya-lopez");
    expect(affiliateFromCookie("pod_via=../../etc")).toBeNull();
  });

  it("creates a creator link that remembers them, tags their checkouts, and tracks what is owed", async () => {
    const created = await affiliates({ action: "create", name: "Maya Lopez", commissionPercent: 15, destination: "home" });
    expect(created.status).toBe(200);
    expect(state.affiliates[0]).toMatchObject({ code: "maya-lopez", commission_percent: 15, active: true });
    expect((await affiliates({ action: "create", name: "Maya Lopez", commissionPercent: 10 })).status).toBe(409);
    expect((await affiliates({ action: "create", name: "Bad", commissionPercent: 95 })).status).toBe(400);

    // The short link carries the code to the landing page, which sets the cookie and counts the visit.
    const redirect = await viaRedirect(new Request(`${ORIGIN}/via/maya-lopez`), { params: Promise.resolve({ code: "maya-lopez" }) });
    expect(redirect.status).toBe(307);
    expect(new URL(redirect.headers.get("location")!).searchParams.get("via")).toBe("maya-lopez");
    const landed = await viaApi(new Request(`${ORIGIN}/api/via`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: "maya-lopez" }) }));
    expect(landed.headers.get("set-cookie")).toContain("pod_via=maya-lopez");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(state.affiliates[0].clicks).toBe(1);
    await viaApi(new Request(`${ORIGIN}/api/via`, { method: "POST", headers: { "Content-Type": "application/json", cookie: "pod_via=maya-lopez" }, body: JSON.stringify({ code: "maya-lopez" }) }));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(state.affiliates[0].clicks).toBe(1);

    // A checkout started with the cookie is credited; the paid order (after a refund) earns commission.
    const checkoutId = randomUUID();
    state.checkouts.push({ id: checkoutId, store_id: STORE_ID, stripe_session_id: "cs_affiliate" } as Checkout);
    await tagCheckoutAffiliate(checkoutId, "pod_via=maya-lopez");
    expect(state.checkouts[0].affiliate_code).toBe("maya-lopez");
    seedOrder({ stripe_session_id: "cs_affiliate", amount_total: 5000, refunded_amount: 1000 } as never);
    const [row] = await listAffiliates(STORE_ID);
    expect(row.stats).toMatchObject({ orders: 1, revenue: 4000, commission: 600 });
    expect(row.owed).toBe(600);

    expect((await affiliates({ action: "payout", id: row.id })).status).toBe(200);
    expect((await listAffiliates(STORE_ID))[0].owed).toBe(0);
    expect((await affiliates({ action: "payout", id: row.id })).status).toBe(409);
  });

  it("ignores paused creators and never re-credits a tagged checkout", async () => {
    await affiliates({ action: "create", name: "First Creator", code: "first", commissionPercent: 10 });
    await affiliates({ action: "create", name: "Second Creator", code: "second", commissionPercent: 10 });
    const checkoutId = randomUUID();
    state.checkouts.push({ id: checkoutId, store_id: STORE_ID } as Checkout);
    await tagCheckoutAffiliate(checkoutId, "pod_via=first");
    await tagCheckoutAffiliate(checkoutId, "pod_via=second");
    expect(state.checkouts[0].affiliate_code).toBe("first");
    const second = state.affiliates.find((a) => a.code === "second")!;
    await affiliates({ action: "active", id: second.id, active: false });
    const other = randomUUID();
    state.checkouts.push({ id: other, store_id: STORE_ID } as Checkout);
    await tagCheckoutAffiliate(other, "pod_via=second");
    expect(state.checkouts[1].affiliate_code ?? null).toBeNull();
    const unknown = await viaRedirect(new Request(`${ORIGIN}/via/second`), { params: Promise.resolve({ code: "second" }) });
    // A paused creator's link still opens the store it belongs to, without the credit.
    expect(unknown.headers.get("location")).toBe(`${ORIGIN}/shops/${STORE_ID}`);
  });
});

describe("bag reminders", () => {
  const snapshot = {
    version: 1, requestHash: "h", brand: "Avelune", supportEmail: "help@avelune.example", currency: "usd", shippingAmount: 0, physical: null,
    lines: [{ productId: "serum", variantId: null, name: "Hyaluronic Serum", label: "", quantity: 2, unitAmount: 1995, image: null, digital: null }],
  };
  const expired = (id: string) => ({ id: "cs_bag", object: "checkout.session", payment_status: "unpaid", expires_at: 1_800_000_000, metadata: { app: "veilcode-cart", checkout_id: id, store_id: STORE_ID } }) as unknown as Stripe.Checkout.Session;

  it("validates the address and writes a plain reminder", () => {
    expect(reminderEmail("")).toBeNull();
    expect(reminderEmail(" Me@Example.com ")).toBe("me@example.com");
    expect(() => reminderEmail("not-an-email")).toThrow();
    const email = buildReminderEmail({ cart_snapshot: snapshot as Checkout["cart_snapshot"], currency: "usd" }, "https://shop.example/shop?bag=1");
    expect(email.subject).toBe("You left something in your bag at Avelune");
    expect(email.text).toContain("2 × Hyaluronic Serum");
    expect(email.text).toContain("$39.90");
  });

  it("sends one reminder that refills the bag, and nothing after the bag is paid for", async () => {
    const id = randomUUID();
    state.checkouts.push({ id, store_id: STORE_ID, stripe_session_id: "cs_bag", currency: "usd", cart_snapshot: snapshot, reminder_email: "shopper@example.com" } as unknown as Checkout);
    expect(await handleExpiredCart(expired(id))).toBe(true);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const message = sendEmail.mock.calls[0][0] as { to: string; text: string };
    expect(message.to).toBe("shopper@example.com");
    expect(message.text).toContain(`/shop?bag=${id}`);
    expect(state.checkouts[0]).toMatchObject({ recovery_email: "shopper@example.com" });
    expect(state.checkouts[0].reminder_sent_at).toBeTruthy();
    expect(state.checkouts[0].expired_at).toBeTruthy();

    // Stripe retries the webhook: no second email.
    await handleExpiredCart(expired(id));
    expect(sendEmail).toHaveBeenCalledTimes(1);

    const restore = async () => (await (await restoreRoute(new Request(`${ORIGIN}/api/cart/restore?bag=${id}&store=${STORE_ID}`))).json()).items;
    expect(await restore()).toEqual([{ productId: "serum", variantId: null, quantity: 2 }]);
    seedOrder({ stripe_session_id: "cs_bag" });
    expect(await restore()).toEqual([]);
  });

  it("records the abandoned bag without emailing when no address was given", async () => {
    const id = randomUUID();
    state.checkouts.push({ id, store_id: STORE_ID, stripe_session_id: "cs_bag", currency: "usd", cart_snapshot: snapshot } as unknown as Checkout);
    await handleExpiredCart(expired(id));
    expect(sendEmail).not.toHaveBeenCalled();
    expect(state.checkouts[0].expired_at).toBeTruthy();
  });
});

describe("order bump, domains and the feature log", () => {
  it("keeps the storefront's bag offer and rejects a bad product id", () => {
    const site = starterSite("Avelune", "catalog");
    expect(parseStoreSite({ ...site, bagOffer: { productId: "travel-case", headline: "Fits everything" } }).bagOffer)
      .toEqual({ productId: "travel-case", headline: "Fits everything" });
    expect(parseStoreSite(site).bagOffer).toBeUndefined();
    expect(() => parseStoreSite({ ...site, bagOffer: { productId: "../x", headline: "" } })).toThrow();
  });

  it("serves the new shopper APIs on a store's own domain", () => {
    for (const path of ["/api/via", "/api/cart/restore", "/api/newsletter"]) expect(siteDomainPath(path, STORE_ID)).toBe(path);
    expect(domainPath("/api/via", { store_id: STORE_ID, kind: "digital", slug: "kit" })).toBe("/api/via");
  });

  it("lists every feature newest first with a real date", () => {
    const dates = FEATURE_LOG.map((f) => f.added);
    expect(dates).toEqual(dates.toSorted().reverse());
    for (const f of FEATURE_LOG) expect(new Date(`${f.added}T00:00:00Z`).toISOString().slice(0, 10)).toBe(f.added);
    expect(new Set(FEATURE_LOG.map((f) => f.name)).size).toBe(FEATURE_LOG.length);
    expect(FEATURE_LOG.filter((f) => f.added === "2026-12-02").map((f) => f.name))
      .toEqual(expect.arrayContaining(["Affiliates", "Bag reminders", "Email campaigns", "Order bump in the bag"]));
  });
});
