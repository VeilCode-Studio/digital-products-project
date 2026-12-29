import { randomUUID } from "node:crypto";
import type Stripe from "stripe";
import { beforeEach, expect, it, vi } from "vitest";
import { billingSessionsExpire, couponsCreate, promotionCodesCreate, resetFakes, seedProduct, seedStorefront, sessionsCreate, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import { starterSite } from "../lib/store-site";
import { startCartCheckout } from "../lib/cart-checkout";
import { fulfillCart } from "../lib/cart-fulfillment";
import { hasBagCodes, quoteBagCode } from "../lib/bag-codes";
import { createDiscountCode, listDiscountCodes, setDiscountCodeActive } from "../lib/discount-codes";

let shop: string, tray: string, bowl: string;
beforeEach(() => {
  resetFakes();
  vi.spyOn(console, "error").mockImplementation(() => {});
  tray = seedProduct({ name: "Tray", price_amount: 1300 }).id; bowl = seedProduct({ name: "Bowl", price_amount: 2900 }).id;
  shop = seedStorefront({ ...starterSite("Willow", "catalog"), productIds: [tray, bowl] }, STORE_ID).id;
  for (const product of state.products) product.storefront_id = shop;
  let made = 0;
  couponsCreate.mockImplementation(async () => ({ id: `coupon_${++made}` }));
  promotionCodesCreate.mockImplementation(async () => ({ id: `promo_${++made}` }));
});
const item = (productId: string) => ({ productId, variantId: null, quantity: 1 });
const quote = (code: string, items = [item(tray), item(bowl)]) => quoteBagCode(STORE_ID, shop, code, items);
const pay = (items: unknown[], code?: string) => startCartCheckout(STORE_ID, randomUUID(), items, shop, undefined, undefined, code);
const row = (code: string) => state.discount_codes.find((entry) => entry.code === code)!;
/** The shopper pays for the newest checkout, with whatever discount it was opened with. */
async function paid(discounts: Stripe.Checkout.Session["discounts"], off: number) {
  const c = state.checkouts.at(-1)!;
  const session = {
    id: c.stripe_session_id, mode: "payment", payment_status: "paid", client_reference_id: c.id, currency: c.currency, discounts,
    amount_subtotal: c.amount, amount_total: c.amount - off, total_details: { amount_discount: off, amount_shipping: 0 },
    metadata: sessionsCreate.mock.calls.at(-1)![0].metadata, customer_details: { email: "buyer@example.com", name: "Test buyer" },
  } as unknown as Stripe.Checkout.Session;
  state.sessions.set(session.id, { ...state.sessions.get(session.id), ...session });
  await fulfillCart(session, null);
}

it("takes a code for every store in the bag, and lets Stripe count its use", async () => {
  await createDiscountCode({ code: "EVERY10", kind: "percent", value: 10, maxRedemptions: 5 }, STORE_ID);
  expect(await quote("every10")).toMatchObject({ code: "EVERY10", amount: 420 });
  await pay([item(tray), item(bowl)], "EVERY10");
  const session = sessionsCreate.mock.calls[0][0];
  expect(session.discounts).toEqual([{ promotion_code: row("EVERY10").stripe_promotion_code_id }]);
  expect(session.allow_promotion_codes).toBeUndefined();
  await paid([{ coupon: null, promotion_code: row("EVERY10").stripe_promotion_code_id as string }] as never, 420);
  expect(state.orders[0]).toMatchObject({ discount_code: "EVERY10", discount_amount: 420 });
});

it("falls back to its own coupon when the code was made in another Stripe account", async () => {
  await createDiscountCode({ code: "MOVED10", kind: "percent", value: 10 }, STORE_ID);
  row("MOVED10").stripe_account_id = "acct_before";
  await pay([item(tray)], "MOVED10");
  expect(sessionsCreate.mock.calls[0][0].discounts).toEqual([{ coupon: expect.stringMatching(/^coupon_/) }]);
});

it("says why a code for every store can't be used, instead of sending the shopper elsewhere", async () => {
  await createDiscountCode({ code: "HOLD", kind: "amount", value: 19.49, maxRedemptions: 1 }, STORE_ID);
  expect(await quote("HOLD")).toMatchObject({ amount: 1949 });
  await setDiscountCodeActive({ id: row("HOLD").id, active: false }, STORE_ID);
  await expect(quote("HOLD")).rejects.toMatchObject({ status: 409, message: "HOLD isn't available right now." });
  Object.assign(row("HOLD"), { active: true, expires_at: "2020-01-01T00:00:00Z" });
  await expect(quote("HOLD")).rejects.toMatchObject({ message: "HOLD has ended." });
  await expect(quote("NOPE")).rejects.toMatchObject({ message: expect.stringContaining("don't recognize") });
});

it("closes open checkouts when a code for every store is paused", async () => {
  await createDiscountCode({ code: "PAUSE10", kind: "percent", value: 10 }, STORE_ID);
  await pay([item(bowl)], "PAUSE10");
  await setDiscountCodeActive({ id: row("PAUSE10").id, active: false }, STORE_ID);
  expect(billingSessionsExpire).toHaveBeenCalled();
});

it("tells the shopper when Stripe refuses a code that was just used up", async () => {
  await createDiscountCode({ code: "LASTONE", kind: "percent", value: 10 }, STORE_ID);
  sessionsCreate.mockRejectedValue(Object.assign(new Error("used"), { type: "StripeInvalidRequestError" }));
  await expect(pay([item(bowl)], "LASTONE")).rejects.toMatchObject({ status: 409, message: expect.stringContaining("LASTONE can't be used") });
});

it("records a bag code on the paid order, so a single-use code is used up", async () => {
  await createDiscountCode({ code: "CLIP50", kind: "amount", value: 12.5, maxRedemptions: 1, scope: "products", storefrontId: shop, productIds: [tray] }, STORE_ID);
  await pay([item(tray)], "CLIP50");
  await paid([{ coupon: "coupon_1", promotion_code: null }] as never, 1250);
  expect(state.orders[0]).toMatchObject({ discount_code: "CLIP50", discount_amount: 1250, amount_total: 50 });
  await expect(quote("CLIP50", [item(tray)])).rejects.toMatchObject({ message: "CLIP50 has been used up." });
  expect((await listDiscountCodes(STORE_ID))[0]).toMatchObject({ state: "Used up", stats: { orders: 1, discounted: 1250 } });
});

it("shows the bag's code box for a live code of its own or one for every store", async () => {
  expect(await hasBagCodes(STORE_ID, shop)).toBe(false);
  await createDiscountCode({ code: "EVERY10", kind: "percent", value: 10 }, STORE_ID);
  expect(await hasBagCodes(STORE_ID, shop)).toBe(true);
  Object.assign(row("EVERY10"), { scope: "storefront", storefront_id: randomUUID() });
  expect(await hasBagCodes(STORE_ID, shop)).toBe(false);
});
