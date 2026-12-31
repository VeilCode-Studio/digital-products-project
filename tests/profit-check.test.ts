import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedOrder, seedPhysicalStore, seedProduct, seedStorefront, state } from "./fakes";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => jar.has(name) ? { value: jar.get(name) } : undefined, set: vi.fn(), delete: vi.fn() }) }));

import { POST as profitRoute } from "../app/api/admin/profit/route";
import { POST as discountsRoute } from "../app/api/admin/discounts/route";
import { POST as siteRoute } from "../app/api/admin/site/route";
import { POST as affiliatesRoute } from "../app/api/admin/affiliates/route";
import { confirmProfit, goalFacts, pageGoalCheck, profitCheck, publishedGoalCheck } from "../lib/profit-check";
import { codeCheck, commissionCheck, freeShippingCheck } from "../lib/profit-questions";
import { goalCheckFrom, isRisky, orderProfit, profitRow, profitWarnings, someNames, type ProfitFacts, type RowInput } from "../lib/profit-shared";
import { createDiscountCode } from "../lib/discount-codes";
import { goodsSold, listAffiliates } from "../lib/affiliates";
import { assistantConfirm, pageGoalProfit, siteGoalProfit } from "../lib/mcp/profit";
import { cardFee } from "../lib/research.types";
import { STORE_ID } from "../lib/store-config";
import { starterSite } from "../lib/store-site";
import type { DeliveryTerms } from "../lib/unit-margin";

const ORIGIN = "https://delivery.example.com";
const json = (route: (req: Request) => Promise<Response>, path: string) => (body: unknown) =>
  route(new Request(`${ORIGIN}${path}`, { method: "POST", headers: { "Content-Type": "application/json", origin: ORIGIN }, body: JSON.stringify(body) }));
const profit = json(profitRoute, "/api/admin/profit"), discounts = json(discountsRoute, "/api/admin/discounts"), affiliates = json(affiliatesRoute, "/api/admin/affiliates"), sites = json(siteRoute, "/api/admin/site");
const percentCode = (percent: number) => ({ percent_off: percent, amount_off: null, currency: null });
const amountCode = (amount: number) => ({ percent_off: null, amount_off: amount, currency: "usd" });

beforeEach(() => {
  resetFakes(); jar.clear(); jar.set("veilcode_owner", "owner-token");
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("the shared sum", () => {
  const buyer: DeliveryTerms = { paidBy: "buyer", ownRate: null }, store: DeliveryTerms = { paidBy: "store", ownRate: null };
  const order = { price: 5000, quantity: 1, currency: "usd", deals: [], cost: 2000, shipping: 500, code: null, commission: 0, terms: () => buyer };

  it("takes the code, then commission on the goods alone, and charges the card fee on delivery too", () => {
    const got = orderProfit({ ...order, code: percentCode(20), commission: 10 });
    expect(got).toMatchObject({ goods: 4000, commission: 400 });
    expect(got.profit).toBe(4000 + 500 - 2000 - 500 - cardFee(4500) - 400);
  });

  it("decides free delivery before the code comes off, as checkout does", () => {
    const got = orderProfit({ ...order, code: percentCode(20), terms: (goods) => goods >= 5000 ? store : buyer });
    expect(got.freeDelivery).toBe(true);
    expect(got.profit).toBe(4000 - 2000 - 500 - cardFee(4000));
  });

  it("never counts an unknown cost as nothing, but still says so when the loss is certain", () => {
    expect(orderProfit({ ...order, cost: null })).toMatchObject({ profit: null, unknown: "cost" });
    expect(orderProfit({ ...order, shipping: null, terms: () => store })).toMatchObject({ profit: null, unknown: "delivery" });
    expect(orderProfit({ ...order, shipping: null, terms: () => store, code: percentCode(70) }).profit).toBeLessThan(0);
    // Where the buyer pays the supplier's own price, it comes in and goes out again.
    expect(orderProfit({ ...order, shipping: null })).toMatchObject({ profit: 3000 - cardFee(5000), unknown: null });
  });

  it("takes no card fee from an order that comes to nothing, and ignores a code in another currency", () => {
    expect(orderProfit({ ...order, code: amountCode(9000), terms: () => store })).toMatchObject({ goods: 0, profit: -2500 });
    expect(orderProfit({ ...order, code: { ...amountCode(9000), currency: "eur" } }).goods).toBe(5000);
  });

  const row = (over: Partial<RowInput> = {}) => profitRow({
    base: { productId: "tray", name: "Tray", image: null, currency: "usd", digital: false }, options: [{ option: null, price: 2000, cost: 1000, shipping: 700 }],
    deals: [], codes: [], alwaysCode: false, commission: 0, termsNow: () => buyer, terms: () => buyer, ...over,
  })!;

  it("finds the order size that leaves least once delivery turns free", () => {
    const got = row({ options: [{ option: null, price: 2000, cost: 1500, shipping: 700 }], terms: (goods) => goods >= 4000 ? store : buyer });
    expect(got.after).toBe(500 - cardFee(2700));
    expect(got.worst).toEqual({ quantity: 2, profit: 4000 - 3000 - 700 - cardFee(4000), freeDelivery: true });
    expect(got.free).toEqual({ quantity: 2, goods: 4000, before: 4000 - 3000 - cardFee(4700), profit: 4000 - 3000 - 700 - cardFee(4000) });
    expect(row()).toMatchObject({ worst: null, free: null });
  });

  it("uses the worst single code, never two at once", () => {
    const codes = [{ ...percentCode(10), code: "TEN", everywhere: false }, { ...percentCode(30), code: "THIRTY", everywhere: false }];
    expect(row({ codes })).toMatchObject({ salePrice: 1400, code: "THIRTY" });
  });

  it("shows the option with a problem, and the lowest otherwise", () => {
    const options = [{ option: "Small", price: 2000, cost: 1000, shipping: 0 }, { option: "Large", price: 2000, cost: 1900, shipping: 0 }, { option: "Huge", price: 9000, cost: null, shipping: 0 }];
    expect(row({ options: options.slice(0, 1).concat(options[2]) })).toMatchObject({ option: "Huge", problem: "cost", after: null, options: 2 });
    expect(row({ options, codes: [{ ...percentCode(10), code: null, everywhere: false }], alwaysCode: true })).toMatchObject({ option: "Large", problem: "loss" });
  });

  it("says when a fixed discount covers the price, and whether that can really make an order free", () => {
    const everywhere = row({ codes: [{ ...amountCode(2500), code: null, everywhere: true }], alwaysCode: true }), limited = row({ codes: [{ ...amountCode(2500), code: null, everywhere: false }], alwaysCode: true });
    expect(profitWarnings({ rows: [everywhere] })[0]).toContain("$25 off covers the whole price of Tray. An order could be free");
    expect(profitWarnings({ rows: [limited] })[0]).toMatch(/bag refuses the code when nothing else is in it/);
    expect(profitWarnings({ rows: [limited] })[0]).not.toMatch(/could be free/);
    expect(row({ codes: [{ ...amountCode(1999), code: null, everywhere: true }], alwaysCode: true }).covers).toBeNull();
    expect(row({ codes: [{ ...amountCode(2500), currency: "eur", code: null, everywhere: true }], alwaysCode: true }).covers).toBeNull();
  });

  it("shows the option free delivery leaves least on, when that is what's being chosen", () => {
    const options = [{ option: "Small", price: 4900, cost: 1450, shipping: 620 }, { option: "Large", price: 6900, cost: 2380, shipping: 890 }], terms = (goods: number) => goods >= 6000 ? store : buyer;
    expect(row({ options, terms, goal: true })).toMatchObject({ option: "Large", free: { quantity: 1, goods: 6900 } });
    expect(row({ options, terms })).toMatchObject({ option: "Small" });
  });

  it("names a few products, not a wall of them", () => {
    expect(someNames(["A"])).toBe("A");
    expect(someNames(["A", "B"])).toBe("A and B");
    expect(someNames(["A", "B", "C", "D", "E"])).toBe("A, B, C and 2 more");
  });
});

/** A storefront with one physical product: $49 and $54 options, $20 to buy, $5 to deliver, $6 charged for delivery. */
function shop() {
  const { product, variants, rates } = seedPhysicalStore();
  rates.find((rate) => rate.id === "rate-free")!.amount = 600;
  for (const variant of variants) Object.assign(variant, { unit_cost: 2000, supplier_shipping: 500 });
  const front = seedStorefront({ ...starterSite("Hearth", "catalog"), productIds: [product.id] });
  state.workspace_apps.push({ store_id: STORE_ID, app_key: "affiliates" }, { store_id: STORE_ID, app_key: "free_shipping" });
  return { product, variants, front };
}
const today = 4900 + 600 - 2000 - 500 - cardFee(5500);

describe("what is live now", () => {
  it("counts a live code, a creator and free delivery on the same order", async () => {
    const { front } = shop();
    await createDiscountCode({ code: "HEARTH10", kind: "percent", value: 10, scope: "storefront", storefrontId: front.id }, STORE_ID);
    state.affiliates.push({ id: randomUUID(), store_id: STORE_ID, code: "maya", name: "Maya", commission_percent: 15, active: true }, { id: randomUUID(), store_id: STORE_ID, code: "old", name: "Old", commission_percent: 50, active: false });
    const check = await freeShippingCheck({ threshold: 4000, productIds: ["glow-lamp"] }, STORE_ID);
    expect(check.rows[0]).toMatchObject({ before: today, salePrice: 4410, commission: Math.round(4410 * 0.15), code: "HEARTH10" });
    expect(check.rows[0].after).toBe(4410 - 2000 - 500 - cardFee(4410) - Math.round(4410 * 0.15));
    expect(check.counted).toEqual(["HEARTH10 (10% off)", "15% to a creator"]);
    // The commission being set stands in for the live one, and a new code stands in for the live code.
    expect((await commissionCheck({ commissionPercent: 20 }, STORE_ID)).rows[0]).toMatchObject({ commission: 882, code: "HEARTH10" });
    expect((await codeCheck({ kind: "percent", value: 50, scope: "storefront", storefrontId: front.id }, STORE_ID)).rows[0]).toMatchObject({ salePrice: 2450, code: null });
  });

  it("leaves out a paused code, another storefront's code and an uninstalled app's creators", async () => {
    const { front } = shop();
    const lamp = seedProduct({ name: "Elsewhere", price_amount: 3000 }), other = seedStorefront({ ...starterSite("Fern", "catalog"), productIds: [lamp.id] });
    await createDiscountCode({ code: "FERN90", kind: "percent", value: 90, scope: "storefront", storefrontId: other.id }, STORE_ID);
    await createDiscountCode({ code: "PAUSED", kind: "percent", value: 90, scope: "storefront", storefrontId: front.id }, STORE_ID);
    state.discount_codes.find((row) => row.code === "PAUSED")!.active = false;
    state.affiliates.push({ id: randomUUID(), store_id: STORE_ID, code: "maya", name: "Maya", commission_percent: 15, active: true });
    state.workspace_apps = state.workspace_apps.filter((row) => row.app_key !== "affiliates");
    const row = (await freeShippingCheck({ threshold: 1_000_000, productIds: ["glow-lamp"] }, STORE_ID)).rows[0];
    expect(row).toMatchObject({ code: null, commission: 0, before: today, after: today, problem: null });
  });

  it("says an unknown cost is unknown, and what an estimate leaves out", async () => {
    const { variants } = shop();
    for (const variant of variants) variant.unit_cost = null as never;
    const check = await commissionCheck({ commissionPercent: 10 }, STORE_ID);
    expect(check.rows[0]).toMatchObject({ before: null, after: null, problem: "cost" });
    expect(check).toMatchObject({ unknown: 1, lowest: null });
    expect(profitWarnings(check)[0]).toContain("PodStore doesn't know what Glow Lamp costs you");
    expect(check.leavesOut.join(" ")).toMatch(/Several items in one order, or another country/);
    expect(check.leavesOut.join(" ")).toMatch(/refunds, ads and sales tax/);
  });

  it("uses the prices on screen for a single-product store, before they're saved", async () => {
    const { product, variants } = seedPhysicalStore();
    for (const variant of variants) Object.assign(variant, { unit_cost: 2000, supplier_shipping: 500 });
    const check = await freeShippingCheck({ threshold: 2000, productId: product.id, variants: variants.map(({ id }) => ({ id, price_amount: 2400 })) }, STORE_ID);
    expect(check.rows[0]).toMatchObject({ price: 2400, problem: "loss" });
  });
});

describe("a free-shipping amount in the storefront studio", () => {
  it("is worked out from figures read once, exactly as the server would", async () => {
    const { product } = shop(), other = seedPhysicalStore({ id: randomUUID(), slug: "other" }).product, digital = seedProduct({ id: "guide", kind: "digital" });
    await createDiscountCode({ code: "TEN", kind: "percent", value: 10, scope: "all" }, STORE_ID);
    const facts = JSON.parse(JSON.stringify(await goalFacts(STORE_ID))) as ProfitFacts;
    for (const threshold of [500, 4900, 7500, 20000]) for (const productIds of [[product.id], [product.id, other.id, digital.id]])
      expect(goalCheckFrom(facts, threshold, productIds, [digital.id])).toEqual(await freeShippingCheck({ threshold, productIds }, STORE_ID));
    expect(goalCheckFrom(facts, 5000, [product.id, "added-since"], [])).toBeNull();
  });

  it("gives the figures only to the signed-in merchant, and only theirs", async () => {
    const { product } = shop();
    const response = await profit({ kind: "free-shipping-facts" });
    expect((await response.json()).facts.products.map((entry: { base: { productId: string } }) => entry.base.productId)).toEqual([product.id]);
    const stranger = randomUUID();
    state.stores.push({ ...state.stores[0], id: stranger, owner_user_id: randomUUID() });
    expect((await goalFacts(stranger)).products).toEqual([]);
    jar.clear();
    expect((await profit({ kind: "free-shipping-facts" })).status).toBe(401);
  });
});

describe("one merchant and another", () => {
  it("never reads another workspace's products, codes or creators", async () => {
    const { product, front, variants } = shop(), stranger = randomUUID();
    state.stores.push({ ...state.stores[0], id: stranger, owner_user_id: randomUUID() });
    expect((await freeShippingCheck({ threshold: 5000, productIds: [product.id] }, stranger)).rows).toEqual([]);
    expect((await freeShippingCheck({ threshold: 5000, productId: product.id, variants: [{ id: variants[0].id, price_amount: 1 }] }, stranger)).rows).toEqual([]);
    expect((await commissionCheck({ commissionPercent: 10 }, stranger)).rows).toEqual([]);
    await expect(codeCheck({ kind: "percent", value: 10, scope: "storefront", storefrontId: front.id }, stranger)).rejects.toMatchObject({ status: 400 });
    state.affiliates.push({ id: randomUUID(), store_id: stranger, code: "theirs", name: "Theirs", commission_percent: 80, active: true });
    expect((await freeShippingCheck({ threshold: 5000, productIds: [product.id] }, STORE_ID)).rows[0].commission).toBe(0);
  });

  it("asks for a signed-in merchant and a real question", async () => {
    shop();
    expect((await profit({ kind: "commission", commissionPercent: 10 })).status).toBe(200);
    expect((await profit({ kind: "commission", commissionPercent: 95 })).status).toBe(400);
    expect((await profit({ kind: "free-shipping", threshold: 5, productIds: [] })).status).toBe(400);
    expect((await profit({ kind: "nonsense" })).status).toBe(400);
    jar.clear();
    expect((await profit({ kind: "commission", commissionPercent: 10 })).status).toBe(401);
  });
});

describe("warning, and letting the merchant decide", () => {
  const risky = { action: "create", code: "HALF60", kind: "percent", value: 60, scope: "all" };

  it("holds back a code that could lose money until the merchant says yes, and a paused one again", async () => {
    shop();
    const held = await discounts(risky), body = await held.json();
    expect(held.status).toBe(409);
    expect(body).toMatchObject({ error_code: "PROFIT_CHECK", error: expect.stringContaining("Glow Lamp could make nothing or lose money"), profit: { losses: 1 } });
    expect(state.discount_codes).toHaveLength(0);
    expect((await discounts({ ...risky, acknowledged: "yes" })).status).toBe(409);
    expect((await discounts({ ...risky, acknowledged: true })).status).toBe(200);
    const { id } = state.discount_codes[0];
    expect((await discounts({ action: "active", id, active: false })).status).toBe(200);
    expect((await discounts({ action: "active", id, active: true })).status).toBe(409);
    expect(state.discount_codes[0].active).toBe(false);
    expect((await discounts({ action: "active", id, active: true, acknowledged: true })).status).toBe(200);
  });

  it("saves a code that leaves a profit without asking", async () => {
    shop();
    expect((await discounts({ ...risky, code: "TEN10", value: 10 })).status).toBe(200);
  });

  it("does the same for a creator, new or switched back on", async () => {
    shop();
    const add = { action: "create", name: "Maya Lopez", commissionPercent: 60, destination: "home" };
    expect((await affiliates(add)).status).toBe(409);
    expect(state.affiliates).toHaveLength(0);
    expect((await affiliates({ ...add, acknowledged: true })).status).toBe(200);
    const { id } = state.affiliates[0];
    expect((await affiliates({ action: "active", id, active: false })).status).toBe(200);
    expect((await affiliates({ action: "active", id, active: true })).status).toBe(409);
    expect((await affiliates({ action: "active", id, active: true, acknowledged: true })).status).toBe(200);
  });

  it("checks a free-shipping amount on publish only when shoppers don't have it yet", async () => {
    const { front, product, variants } = shop();
    for (const variant of variants) variant.unit_cost = 4500;
    const site = { ...front.site_draft!, freeShipping: { threshold: 4900 } };
    const first = await publishedGoalCheck(STORE_ID, front.id, site);
    expect(first && isRisky(first)).toBe(true);
    state.storefronts[0].site_published = site as never;
    expect(await publishedGoalCheck(STORE_ID, front.id, site)).toBeNull();
    expect(await publishedGoalCheck(STORE_ID, front.id, { ...site, freeShipping: undefined })).toBeNull();
    // A storefront's product follows the bag's amount, not its own page.
    expect(await pageGoalCheck(STORE_ID, { id: product.id, page: { freeShipping: { threshold: 4900 } }, variants: [] })).toBeNull();
    state.workspace_apps = [];
    state.storefronts[0].site_published = null;
    expect(await publishedGoalCheck(STORE_ID, front.id, site)).toBeNull();
  });

  it("keeps the storefront as it was until the merchant says yes, then publishes the amount", async () => {
    const { front, variants } = shop();
    for (const variant of variants) variant.unit_cost = 4500;
    const publish = { action: "publish", storefrontId: front.id, revision: 0, site: { ...front.site_draft!, freeShipping: { threshold: 4900 } } };
    const held = await sites(publish);
    expect(held.status).toBe(409);
    expect(await held.json()).toMatchObject({ error_code: "PROFIT_CHECK", profit: { rows: [{ name: "Glow Lamp", free: { quantity: 1, goods: 4900 } }] } });
    expect(state.storefronts[0].site_published?.freeShipping).toBeUndefined();
    // A draft is never held back.
    expect((await sites({ ...publish, action: "save" })).status).toBe(200);
    expect((await sites({ ...publish, revision: 1, acknowledged: true })).status).toBe(200);
    expect(state.storefronts[0].site_published?.freeShipping).toEqual({ threshold: 4900 });
  });

  it("still lets the merchant go ahead when the check can't be done", async () => {
    const broken = async () => { throw new Error("offline"); };
    await expect(confirmProfit(undefined, broken)).rejects.toMatchObject({ status: 409, details: { error_code: "PROFIT_CHECK", profit: null } });
    await expect(confirmProfit(true, broken)).resolves.toBeUndefined();
    await expect(confirmProfit(undefined, async () => null)).resolves.toBeUndefined();
  });
});

describe("assistants", () => {
  it("get the same figures with a free-shipping amount, and are told how to go ahead", async () => {
    const { product, front, variants } = shop();
    for (const variant of variants) variant.unit_cost = 4500;
    const told = await siteGoalProfit(STORE_ID, { ...front.site_draft!, freeShipping: { threshold: 4900 } });
    const same = await profitCheck({ kind: "free-shipping", threshold: 4900, site: { productIds: [product.id] } }, STORE_ID);
    expect(told.freeShippingProfit).toMatchObject({ profitPerSale: [{ product: "Glow Lamp", profitInSaleCents: same.rows[0].after, problem: "loss" }], warning: expect.stringContaining("Tell the merchant"), notIncluded: same.leavesOut });
    expect(await siteGoalProfit(STORE_ID, { ...front.site_draft! })).toEqual({});
    expect(await pageGoalProfit(STORE_ID, { id: product.id, page: { freeShipping: { threshold: 4900 } } })).toEqual({});
    await expect(assistantConfirm(() => confirmProfit(undefined, async () => same))).rejects.toMatchObject({ status: 409, message: expect.stringContaining("profit_warning_accepted true only if they choose") });
  });
});

describe("commission", () => {
  it("is worked out on the goods: no delivery or tax, refunds off, and a gift card counted as payment", () => {
    const order = { amount_total: 5980, tax_amount: 380, refunded_amount: 0, physical_snapshot: { shipping: { amount: 600 } } } as never;
    expect(goodsSold(order)).toBe(5000);
    expect(goodsSold({ amount_total: 980, tax_amount: 380, refunded_amount: 0, physical_snapshot: { shipping: { amount: 600 } } } as never, 5000)).toBe(5000);
    expect(goodsSold({ amount_total: 5980, tax_amount: 380, refunded_amount: 2000, physical_snapshot: { shipping: { amount: 600 } } } as never)).toBe(3000);
  });

  it("pays a creator for an order a gift card covered, and nothing once that order is refunded to the card", async () => {
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "affiliates" });
    state.affiliates.push({ id: randomUUID(), store_id: STORE_ID, code: "maya", name: "Maya", email: null, commission_percent: 10, active: true, clicks: 0, created_at: new Date().toISOString() });
    state.checkouts.push({ id: randomUUID(), store_id: STORE_ID, stripe_session_id: "cs_gift", affiliate_code: "maya" } as never);
    seedOrder({ stripe_session_id: "cs_gift", amount_total: 0, refunded_amount: null } as never);
    state.gift_card_redemptions.push({ id: randomUUID(), gift_card_id: randomUUID(), store_id: STORE_ID, stripe_session_id: "cs_gift", amount: 4000 } as never);
    expect((await listAffiliates(STORE_ID))[0].stats).toMatchObject({ orders: 1, revenue: 4000, commission: 400 });
    state.gift_card_redemptions = [];
    expect((await listAffiliates(STORE_ID))[0].stats).toMatchObject({ revenue: 0, commission: 0 });
  });
});
