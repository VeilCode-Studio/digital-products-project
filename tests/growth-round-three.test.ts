import { beforeEach, describe, expect, it, vi } from "vitest";
import type Stripe from "stripe";
import { couponsCreate, promotionCodesCreate, promotionCodesUpdate, resetFakes, seedProduct, sendBatch, sendEmail, state } from "./fakes";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: vi.fn(), delete: vi.fn() }),
  headers: async () => new Headers({ host: "delivery.example.com" }),
}));

import { POST as campaignsRoute } from "../app/api/admin/campaigns/route";
import { POST as giftCardsRoute } from "../app/api/admin/gift-cards/route";
import { buildCampaignEmail, parseCampaign } from "../lib/campaigns";
import { timeLeft } from "../components/countdown";
import { parseCountdownEnd } from "../lib/countdown-time";
import { parseStoreSite, siteLink, starterSite } from "../lib/store-site";
import { parseStorePage, starterStorePage } from "../lib/store-page";
import { fulfillGiftCardPurchase, GIFT_CARD_APP, giftCode, recordGiftCardRedemption } from "../lib/gift-cards";
import { siteDomainPath } from "../lib/site-domain-rules";
import { featureForPath } from "../lib/platform-feature-definitions";
import { FEATURE_LOG } from "../lib/feature-log";
import { STORE_ID } from "../lib/store-config";

const ORIGIN = "https://delivery.example.com";
const json = (route: (req: Request) => Promise<Response>, path: string) => (body: unknown) =>
  route(new Request(`${ORIGIN}${path}`, { method: "POST", headers: { "Content-Type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) }));
const campaigns = json(campaignsRoute, "/api/admin/campaigns");
const giftCards = json(giftCardsRoute, "/api/admin/gift-cards");

beforeEach(() => {
  resetFakes();
  jar.clear();
  jar.set("veilcode_owner", "owner-token");
  // These features are apps (lib/apps.ts); the workspace has them installed.
  state.workspace_apps.push({ store_id: STORE_ID, app_key: "gift_cards" });
  state.workspace_apps.push({ store_id: STORE_ID, app_key: "countdown" });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("products in campaign emails", () => {
  const product = { id: "p1", name: "Glow <Serum>", tagline: "Bright skin", price: 2900, currency: "usd", image: "https://cdn.example/serum.jpg", url: "https://shop.example/p/serum" };

  it("shows each product with its photo, price and a Shop now link, escaped", () => {
    const email = buildCampaignEmail({ subject: "New", body: "Hello", button_label: null, button_url: null }, "Avelune", "https://u.example/x", [product]);
    expect(email.html).toContain("Glow &lt;Serum&gt;");
    expect(email.html).toContain('src="https://cdn.example/serum.jpg"');
    expect(email.html).toContain("$29.00");
    expect(email.html).toContain('href="https://shop.example/p/serum"');
    expect(email.html).toContain("Shop now");
    expect(email.text).toContain("Glow <Serum> ($29.00)\nBright skin\nShop now: https://shop.example/p/serum");
  });

  it("allows up to three valid products", () => {
    expect(parseCampaign({ subject: "a", body: "b", productIds: ["x", "y", "x"] }).product_ids).toEqual(["x", "y"]);
    expect(() => parseCampaign({ subject: "a", body: "b", productIds: ["a", "b", "c", "d"] })).toThrow("up to 3");
    expect(() => parseCampaign({ subject: "a", body: "b", productIds: ["../x"] })).toThrow();
  });

  it("puts a live product in the email that goes out, and leaves drafts out", async () => {
    const live = seedProduct({ slug: "serum", name: "Hyaluronic Serum", status: "published", price_amount: 2900 });
    const draft = seedProduct({ slug: "secret", name: "Unreleased Cream", status: "draft", price_amount: 1900 });
    state.subscribers.push({ id: crypto.randomUUID(), store_id: STORE_ID, email: "a@example.com", marketing_consent: true, unsubscribed_at: null, unsubscribe_token: "tokA", created_at: new Date().toISOString() });
    const { campaign } = await (await campaigns({ action: "save", subject: "New in", body: "Look:", productIds: [live.id, draft.id] })).json();
    expect(state.email_campaigns[0].product_ids).toEqual([live.id, draft.id]);
    expect((await campaigns({ action: "send", id: campaign.id })).status).toBe(200);
    const sent = (sendBatch.mock.calls[0][0] as { html: string }[])[0];
    expect(sent.html).toContain("Hyaluronic Serum");
    expect(sent.html).toContain("/p/serum");
    expect(sent.html).not.toContain("Unreleased Cream");
  });
});

describe("countdown timers", () => {
  it("counts down and stops at zero", () => {
    expect(timeLeft(Date.UTC(2026, 11, 3, 1, 2, 3), Date.UTC(2026, 11, 1))).toEqual({ days: 2, hours: 1, minutes: 2, seconds: 3 });
    expect(timeLeft(1000, 2000)).toBeNull();
  });

  it("accepts an end within a year and refuses nonsense", () => {
    const now = Date.UTC(2026, 11, 1);
    expect(parseCountdownEnd("", now)).toBeNull();
    expect(parseCountdownEnd("2026-12-24T18:00:00.000Z", now)).toBe("2026-12-24T18:00:00.000Z");
    expect(parseCountdownEnd("not a date", now)).toBeUndefined();
    expect(parseCountdownEnd("2030-01-01T00:00:00Z", now)).toBeUndefined();
  });

  it("is saved on storefronts and on a product page's announcement bar", () => {
    const end = new Date(Date.now() + 86_400_000).toISOString();
    const site = parseStoreSite({ ...starterSite("Avelune", "catalog"), countdown: { label: "Sale ends in", endsAt: end } });
    expect(site.countdown).toEqual({ label: "Sale ends in", endsAt: end });
    expect(() => parseStoreSite({ ...starterSite("Avelune", "catalog"), countdown: { label: "x", endsAt: "soon" } })).toThrow("countdown");
    const product = seedProduct({ kind: "physical", slug: "lamp" });
    const page = starterStorePage();
    page.sections.unshift({ id: "announcement", type: "announcement", enabled: true, data: { text: "Sale", endsAt: end } });
    const parsed = parseStorePage(page, STORE_ID, product.id).sections.find((s) => s.type === "announcement");
    expect(parsed?.type === "announcement" && parsed.data.endsAt).toBe(end);
  });
});

describe("gift cards", () => {
  const settle = (card: Record<string, unknown>, spent: number, sessionId = "cs_spend") => ({
    id: sessionId, object: "checkout.session", payment_status: "paid", total_details: { amount_discount: spent },
    discounts: [{ promotion_code: card.stripe_promotion_code_id }], metadata: {},
  }) as unknown as Stripe.Checkout.Session;

  it("makes a stable, readable code from the card's id", () => {
    const code = giftCode("11111111-2222-4333-8444-555555555555");
    expect(code).toMatch(/^GIFT-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(giftCode("11111111-2222-4333-8444-555555555555")).toBe(code);
  });

  it("issues an owner card as a single-use Stripe code and emails the recipient", async () => {
    const response = await giftCards({ action: "issue", amount: 25, currency: "usd", recipientName: "Alex", recipientEmail: "Alex@Example.com", message: "Thank you!" });
    expect(response.status).toBe(200);
    const card = state.gift_cards[0];
    expect(card).toMatchObject({ status: "active", source: "owner", initial_amount: 2500, balance: 2500, recipient_email: "alex@example.com" });
    expect(card.code).toBe(giftCode(String(card.id)));
    expect(couponsCreate.mock.calls[0][0]).toMatchObject({ amount_off: 2500, currency: "usd", duration: "once" });
    expect(promotionCodesCreate.mock.calls[0][0]).toMatchObject({ code: card.code, max_redemptions: 1 });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0]).toMatchObject({ to: "alex@example.com" });
    expect((sendEmail.mock.calls[0][0] as { text: string }).text).toContain(String(card.code));
    expect((await giftCards({ action: "issue", amount: 5000 })).status).toBe(400);
  });

  it("keeps the same code for the balance left after an order, and records each order once", async () => {
    await giftCards({ action: "issue", amount: 50 });
    const card = state.gift_cards[0];
    const firstPromo = card.stripe_promotion_code_id;
    await recordGiftCardRedemption(settle(card, 2000), null);
    expect(state.gift_cards[0]).toMatchObject({ balance: 3000, status: "active" });
    expect(state.gift_cards[0].stripe_promotion_code_id).not.toBe(firstPromo);
    expect(promotionCodesUpdate).toHaveBeenCalledWith(firstPromo, { active: false }, {});
    expect(promotionCodesCreate.mock.calls.at(-1)![0]).toMatchObject({ code: card.code, max_redemptions: 1 });
    expect(couponsCreate.mock.calls.at(-1)![0]).toMatchObject({ amount_off: 3000 });
    // Stripe retries the same event: nothing changes.
    await recordGiftCardRedemption(settle({ stripe_promotion_code_id: firstPromo }, 2000), null);
    expect(state.gift_cards[0].balance).toBe(3000);
    expect(state.gift_card_redemptions).toHaveLength(1);
    // The rest is spent on a second order.
    await recordGiftCardRedemption(settle(state.gift_cards[0], 3000, "cs_second"), null);
    expect(state.gift_cards[0]).toMatchObject({ balance: 0, status: "used" });
  });

  it("issues a bought card only after payment, for the amount paid, exactly once", async () => {
    state.gift_cards.push({ id: "11111111-2222-4333-8444-555555555555", store_id: STORE_ID, storefront_id: null, code: null, initial_amount: 5000, balance: 5000, currency: "usd",
      status: "pending", source: "purchase", recipient_email: "friend@example.com", recipient_name: "Sam", sender_name: "Jo", message: "Enjoy", stripe_session_id: "cs_gift", stripe_account_id: null });
    const session = (over: Record<string, unknown> = {}) => ({ id: "cs_gift", payment_status: "paid", amount_total: 5000, currency: "usd", livemode: false,
      customer_details: { email: "jo@example.com" }, metadata: { app: GIFT_CARD_APP, gift_card_id: "11111111-2222-4333-8444-555555555555" }, ...over }) as unknown as Stripe.Checkout.Session;
    expect(await fulfillGiftCardPurchase(session({ amount_total: 100 }), null)).toBe(false);
    expect(state.gift_cards[0].status).toBe("pending");
    expect(await fulfillGiftCardPurchase(session(), null)).toBe(true);
    expect(state.gift_cards[0]).toMatchObject({ status: "active", buyer_email: "jo@example.com", code: giftCode("11111111-2222-4333-8444-555555555555") });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect((sendEmail.mock.calls[0][0] as { subject: string }).subject).toBe("Jo sent you a $50 gift card for PodStore");
    await fulfillGiftCardPurchase(session(), null);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("is a storefront page and menu link, served on store domains and paused with storefronts", () => {
    const site = parseStoreSite({ ...starterSite("Avelune", "catalog"), giftCards: { enabled: true, amounts: [5000, 2500, 2500], currency: "usd" },
      navigation: [{ label: "Gift cards", target: "gift-card" }] });
    expect(site.giftCards).toEqual({ enabled: true, amounts: [2500, 5000], currency: "usd" });
    expect(siteLink("gift-card", site, "/sites/abc")).toBe("/sites/abc/gift-card");
    expect(() => parseStoreSite({ ...starterSite("A", "catalog"), giftCards: { enabled: true, amounts: [99], currency: "usd" } })).toThrow();
    expect(siteDomainPath("/gift-card", STORE_ID)).toBe(`/shops/${STORE_ID}/gift-card`);
    expect(siteDomainPath("/api/gift-cards/checkout", STORE_ID)).toBe("/api/gift-cards/checkout");
    expect(featureForPath(`/shops/${STORE_ID}/gift-card`)).toBe("storefronts");
    expect(featureForPath("/api/gift-cards/checkout")).toBe("storefronts");
  });
});

it("logs the three new features", () => {
  const today = FEATURE_LOG.filter((f) => f.added === "2026-12-02").map((f) => f.name);
  expect(today).toEqual(expect.arrayContaining(["Gift cards", "Countdown timers", "Products in campaign emails"]));
});
