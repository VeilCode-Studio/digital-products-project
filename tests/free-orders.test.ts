import { randomUUID } from "node:crypto";
import type Stripe from "stripe";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { promotionCodesCreate, refundsCreate, resetFakes, seedPhysicalOrder, seedPhysicalStore, seedProduct, seedStorefront, sendEmail, sessionsCreate, state } from "./fakes";
import { startCartCheckout } from "../lib/cart-checkout";
import { createDiscountCode } from "../lib/discount-codes";
import { starterSite } from "../lib/store-site";
import { STORE_ID } from "../lib/store-config";
import { checkoutSettled } from "../lib/checkout-settled";
import { GIFT_CARD_PAYMENT } from "../lib/code-scope";
import { discountFromSession } from "../lib/discount-codes";
import { paymentBreakdown } from "../lib/fulfil-view";
import { recordGiftCardRedemption, restoreGiftCard } from "../lib/gift-cards";
import { buildDelayNoticeEmail } from "../lib/physical-email";
import type { Order } from "../lib/database.types";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: vi.fn(), delete: vi.fn() }) }));

import { POST as fulfil } from "../app/api/admin/fulfillment/route";
import { POST as giftCards } from "../app/api/admin/gift-cards/route";
import { POST as webhook } from "../app/api/stripe-webhook/route";

const ORIGIN = "https://delivery.example.com";
const post = (handler: (req: Request) => Promise<Response>, path: string, body: unknown) =>
  handler(new Request(`${ORIGIN}${path}`, { method: "POST", headers: { "Content-Type": "application/json", origin: ORIGIN, "stripe-signature": "sig_test" }, body: JSON.stringify(body) }));
const cancel = (order: Order) => post(fulfil, "/api/admin/fulfillment", { orderId: order.id, expected: order.fulfillment_status, action: "cancelled", refund: true });
const event = (session: Record<string, unknown>) => post(webhook, "/api/stripe-webhook", { id: "evt_free", type: "checkout.session.completed", data: { object: {
  id: "cs_free", status: "complete", payment_status: "paid", payment_intent: null, payment_link: "plink_l2k", customer_details: { email: "buyer@example.com" }, amount_total: 0, currency: "usd", ...session,
} } });

/** An order whose Stripe session took no payment, or took `total` on the card. */
function order(total: number, overrides: Partial<Order> = {}) {
  const row = seedPhysicalOrder({ amount_total: total, ...overrides });
  state.sessions.set(row.stripe_session_id, { id: row.stripe_session_id, status: "complete", payment_status: "paid", amount_total: total, payment_intent: total ? "pi_test_1" : null });
  return row;
}
async function spend(amount: number, sessionId: string) {
  await post(giftCards, "/api/admin/gift-cards", { action: "issue", amount: 50, currency: "usd" });
  const card = state.gift_cards[0];
  await recordGiftCardRedemption({ id: sessionId, total_details: { amount_discount: amount }, discounts: [{ promotion_code: card.stripe_promotion_code_id }] } as unknown as Stripe.Checkout.Session, null);
}
const saved = (row: Order) => state.orders.find((entry) => entry.id === row.id)!;

beforeEach(() => {
  resetFakes(); jar.clear(); jar.set("veilcode_owner", "owner-token");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  state.workspace_apps.push({ store_id: STORE_ID, app_key: "gift_cards" });
  seedPhysicalStore();
});

describe("a checkout with nothing to pay", () => {
  it("counts only when Stripe says it is complete and worth zero", () => {
    const settled = (status: string | null, payment_status: string, amount_total: number | null) => checkoutSettled({ status, payment_status, amount_total } as Stripe.Checkout.Session);
    expect(settled("complete", "paid", 0)).toBe(true);
    expect(settled("complete", "no_payment_required", 0)).toBe(true);
    expect(settled("open", "paid", 0)).toBe(false);
    expect(settled("open", "no_payment_required", 0)).toBe(false);
    expect(settled("expired", "no_payment_required", 0)).toBe(false);
    expect(settled("open", "unpaid", 0)).toBe(false);
    expect(settled("complete", "unpaid", 0)).toBe(false);
    // A bank payment still on its way: complete, not yet paid.
    expect(settled("complete", "unpaid", 2900)).toBe(false);
    expect(settled("complete", "no_payment_required", 2900)).toBe(false);
    expect(settled("complete", "no_payment_required", null)).toBe(false);
    expect(settled("complete", "paid", 2900)).toBe(true);
  });

  it("makes one order and one email, however often Stripe repeats it", async () => {
    for (let i = 0; i < 3; i++) expect((await event({})).status).toBe(200);
    expect(state.orders).toHaveLength(1);
    expect(state.orders[0]).toMatchObject({ amount_total: 0, email_status: "sent" });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("makes no order while it is open, expired or unpaid", async () => {
    for (const session of [{ status: "open" }, { status: "expired" }, { payment_status: "unpaid" }, { status: "open", payment_status: "no_payment_required" }]) await event(session);
    expect(state.orders).toHaveLength(0);
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

describe("cancelling an order that took no card payment", () => {
  it("cancels without asking Stripe for a refund, and doesn't promise one", async () => {
    const row = order(0, { discount_code: "FREE60", discount_amount: 10795 });
    expect((await cancel(row)).status).toBe(200);
    expect(refundsCreate).not.toHaveBeenCalled();
    expect(saved(row)).toMatchObject({ fulfillment_status: "cancelled", refunded_amount: 0, refund_id: null });
    const text = sendEmail.mock.calls[0][0].text as string;
    expect(text).toContain("nothing to refund");
    expect(text).not.toMatch(/\$0|business days/);
  });

  it("still refuses when a paid order's payment can't be found", async () => {
    const row = order(10795);
    state.sessions.set(row.stripe_session_id, { id: row.stripe_session_id, status: "complete", amount_total: 10795, payment_intent: null });
    expect((await cancel(row)).status).toBe(502);
    expect(saved(row).fulfillment_status).toBe("needs_ordering");
  });

  it("offers a plain cancellation in the delay notice", () => {
    const input = { shipBy: "2027-02-01", previousShipBy: "2027-01-10", reason: "", cancelUrl: "https://x.test", needsConsent: true };
    const free = buildDelayNoticeEmail(order(0, { discount_code: "FREE60", discount_amount: 10795 }), input).text;
    expect(free).toContain("nothing to refund");
    expect(free).not.toMatch(/full refund|refund you in full/);
    const gift = buildDelayNoticeEmail(order(0, { discount_code: GIFT_CARD_PAYMENT, discount_amount: 4000 }), input).text;
    expect(gift).toContain("$40 put back on your gift card");
    expect(buildDelayNoticeEmail(order(10795), input).text).toContain("full refund of $107.95, including shipping.");
  });
});

describe("cancelling an order a gift card paid for", () => {
  it("puts the money back on the same code, once", async () => {
    const row = order(0, { discount_code: GIFT_CARD_PAYMENT, discount_amount: 5000 });
    await spend(5000, row.stripe_session_id);
    const code = state.gift_cards[0].code;
    expect(state.gift_cards[0]).toMatchObject({ balance: 0, status: "used" });
    expect((await cancel(row)).status).toBe(200);
    expect(state.gift_cards[0]).toMatchObject({ balance: 5000, status: "active", code });
    expect(promotionCodesCreate.mock.calls.at(-1)![0]).toMatchObject({ code, max_redemptions: 1 });
    expect(sendEmail.mock.calls.at(-1)![0].text).toContain("$50 is back on your gift card");
    expect(await restoreGiftCard(row.stripe_session_id)).toBe(0);
    expect(state.gift_cards[0].balance).toBe(5000);
  });

  it("refunds the card payment and the gift card part separately", async () => {
    const row = order(2000, { discount_code: GIFT_CARD_PAYMENT, discount_amount: 3000 });
    await spend(3000, row.stripe_session_id);
    refundsCreate.mockResolvedValueOnce({ id: "re_1", amount: 2000 });
    expect((await cancel(row)).status).toBe(200);
    expect(saved(row)).toMatchObject({ refunded_amount: 2000 });
    expect(state.gift_cards[0].balance).toBe(5000);
    expect(sendEmail.mock.calls.at(-1)![0].text).toMatch(/refunded \$20[\s\S]*\$30 is back on your gift card/);
  });

  it("isn't cancelled until the gift card is topped up, and a second try adds the money once", async () => {
    const row = order(0, { discount_code: GIFT_CARD_PAYMENT, discount_amount: 3000 });
    await spend(3000, row.stripe_session_id);
    promotionCodesCreate.mockRejectedValueOnce(new Error("Stripe is down"));
    expect((await cancel(row)).status).toBe(502);
    expect(saved(row).fulfillment_status).toBe("needs_ordering");
    expect(state.gift_cards[0].balance).toBe(2000);
    expect((await cancel(row)).status).toBe(200);
    expect(state.gift_cards[0].balance).toBe(5000);
  });

  it("doesn't add it twice when only the last step failed", async () => {
    const session = `cs_${randomUUID()}`;
    await spend(3000, session);
    const record = { ...state.gift_card_redemptions[0] };
    await restoreGiftCard(session);
    state.gift_card_redemptions.push(record);
    await restoreGiftCard(session);
    expect(state.gift_cards[0].balance).toBe(5000);
    expect(state.gift_card_redemptions).toHaveLength(0);
  });
});

describe("a gift card on the order record", () => {
  it("is saved as a payment, without its code", async () => {
    await spend(3000, "cs_gifted");
    const used = await discountFromSession({ id: "cs_gifted", total_details: { amount_discount: 3000 }, discounts: [{ promotion_code: "promo_spent" }] } as unknown as Stripe.Checkout.Session, STORE_ID);
    expect(used).toEqual({ discountCode: GIFT_CARD_PAYMENT, discountAmount: 3000 });
    const view = paymentBreakdown(order(2000, { discount_code: used.discountCode, discount_amount: used.discountAmount }))!;
    expect(view).toMatchObject({ giftCard: 3000, discount: 0, code: null, total: 2000 });
  });
});

// Straight from the bag to the order: what Stripe reports, the order it makes, the emails, the files and the parcel.
describe.each([
  ["a code that makes it free", "no_payment_required", false],
  ["a gift card that pays for all of it", "paid", true],
] as const)("a bag paid for by %s", (_name, payment_status, byGiftCard) => {
  it("makes exactly one order, one email, one download and one parcel to send, however often Stripe repeats it", async () => {
    const guide = seedProduct({ slug: "guide", name: "Care Guide", price_amount: 900 }), lamp = state.products.find((entry) => entry.kind === "physical")!;
    const front = seedStorefront({ ...starterSite("Lumora", "catalog"), productIds: [guide.id, lamp.id] });
    const variant = state.product_variants.find((entry) => entry.product_id === lamp.id && entry.active)!;
    lamp.us_shipping = "free";
    if (byGiftCard) await post(giftCards, "/api/admin/gift-cards", { action: "issue", amount: 500, currency: "usd" });
    else await createDiscountCode({ code: "ONUS", kind: "amount", value: 500 }, STORE_ID);
    const promotion = byGiftCard ? state.gift_cards[0].stripe_promotion_code_id : state.discount_codes[0].stripe_promotion_code_id;
    sendEmail.mockClear();
    await startCartCheckout(STORE_ID, randomUUID(), [{ productId: guide.id, variantId: null, quantity: 1 }, { productId: lamp.id, variantId: variant.id, quantity: 1 }], front.id);
    const checkout = state.checkouts.at(-1)!;
    const session = {
      ...state.sessions.get(checkout.stripe_session_id!), id: checkout.stripe_session_id, mode: "payment", status: "complete", payment_status, payment_intent: null, client_reference_id: checkout.id, currency: checkout.currency,
      amount_subtotal: checkout.amount, amount_total: 0, total_details: { amount_discount: checkout.amount, amount_shipping: 0 }, discounts: [{ coupon: null, promotion_code: promotion }],
      metadata: sessionsCreate.mock.calls.at(-1)![0].metadata, customer_details: { email: "buyer@example.com", name: "Test buyer" },
      collected_information: { shipping_details: { name: "Test buyer", address: { line1: "1 Test Street", city: "Austin", state: "TX", postal_code: "78701", country: "US" } } },
    };
    state.sessions.set(session.id!, session as never);
    for (let time = 0; time < 3; time++) expect((await post(webhook, "/api/stripe-webhook", { id: `evt_${time}`, type: "checkout.session.completed", data: { object: session } })).status).toBe(200);

    expect(state.orders).toHaveLength(1);
    expect(state.orders[0]).toMatchObject({ amount_total: 0, kind: "physical", email: "buyer@example.com", email_status: "sent", fulfillment_status: "needs_ordering", shipping_address: { line1: "1 Test Street", country: "US" }, ...(byGiftCard ? {} : { discount_code: "ONUS" }) });
    const mail = sendEmail.mock.calls.map(([message]) => message as { to: string; text: string }).filter((message) => message.to === "buyer@example.com");
    expect(mail).toHaveLength(1);
    expect(mail[0].text).toContain("Total paid: $0.00");
    expect(mail[0].text).toMatch(/Care Guide: https:\/\/\S+\/api\/cart\/download\?token=/);
    expect(mail[0].text).toContain("1 Test Street");
    expect(state.cart_downloads).toHaveLength(1);
    expect(state.cart_downloads[0]).toMatchObject({ order_id: state.orders[0].id, product_id: guide.id });
    expect(state.gift_card_redemptions).toHaveLength(byGiftCard ? 1 : 0);
    if (byGiftCard) expect(state.gift_card_redemptions[0]).toMatchObject({ amount: checkout.amount, stripe_session_id: session.id });
  });
});
