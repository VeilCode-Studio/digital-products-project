import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetFakes, seedPhysicalStore, seedStorefront, sessionsCreate, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";

const printfulRate = vi.hoisted(() => vi.fn());
const cjQuotes = vi.hoisted(() => vi.fn());
const cjVariants = vi.hoisted(() => vi.fn());
vi.mock("../lib/printful", async (load) => ({ ...(await load<typeof import("../lib/printful")>()), printfulShippingRate: printfulRate }));
vi.mock("../lib/cj", async (load) => ({
  ...(await load<typeof import("../lib/cj")>()),
  cjConfigured: () => true,
  cjVariantPrices: cjVariants,
  cjShippingQuotes: cjQuotes,
}));

import { quoteShipping, type QuoteLine } from "../lib/shipping-quote";
import { startPhysicalCheckout } from "../lib/physical-checkout";
import { startCartCheckout } from "../lib/cart-checkout";
import { estimateShipping } from "../lib/shipping-estimate";
import { starterSite } from "../lib/store-site";
import { deliveryOptions, parseShippingSettings } from "../lib/shipping-countries";
import { buildPolicy } from "../lib/store-policies";

const BLACK = "0b5e3c3e-6f4a-4f63-9a3c-1f0d3a1e2b01";
const settings = parseShippingSettings({ countries: { CA: { free: false }, GB: { free: true }, AU: { free: false } } });
const supplierUs = parseShippingSettings({ usLive: true });
const printed = (quantity = 1): QuoteLine => ({ name: "Hoodie", profileId: "p1", quantity, supplierSku: "printful:4012", supplierUrl: null });
const cj = (): QuoteLine => ({ name: "Lamp", profileId: "p1", quantity: 2, supplierSku: "CJ-SKU", supplierUrl: "https://cjdropshipping.com/product/lamp-p-ABC123.html" });
const own = (): QuoteLine => ({ name: "Candle", profileId: "p1", quantity: 1, supplierSku: null, supplierUrl: null });

beforeEach(() => {
  resetFakes();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  printfulRate.mockReset().mockResolvedValue({ method: "STANDARD", amount: 1200, minDays: 6, maxDays: 12 });
  cjVariants.mockReset().mockResolvedValue([{ vid: "VID1", sku: "CJ-SKU", cost: 500, usStock: 100 }]);
  cjQuotes.mockReset().mockResolvedValue([{ name: "CJPacket", cost: 700, minDays: 8, maxDays: 15 }]);
});

describe("shipping settings", () => {
  it("means the United States only until a country is switched on", () => {
    expect(deliveryOptions(undefined)).toMatchObject({ countries: ["US"], quoted: false });
    expect(deliveryOptions({ countries: { FR: { free: true } } }).countries).toEqual(["US"]);
    expect(deliveryOptions({ countries: { AU: {} } })).toMatchObject({ countries: ["US", "AU"], quoted: true, abroad: [{ code: "AU", free: false }] });
  });
});

describe("delivery quotes", () => {
  it("adds up Printful's and CJ's charges for the destination, with the longest delivery", async () => {
    const quote = await quoteShipping("s1", "CA", [printed(2), cj()], settings);
    expect(quote).toEqual({ amount: 1900, minDays: 8, maxDays: 15 });
    expect(printfulRate).toHaveBeenCalledWith("s1", "CA", [{ catalogVariantId: 4012, quantity: 2 }]);
    expect(cjQuotes).toHaveBeenCalledWith("CN", null, [{ vid: "VID1", quantity: 2 }], "CA");
  });

  it("still prices a CJ listing whose option was never chosen, from its dearest option", async () => {
    cjVariants.mockResolvedValue([{ vid: "SMALL", sku: "A", cost: 500, usStock: 9 }, { vid: "LARGE", sku: "B", cost: 650, usStock: 9 }]);
    const line = { ...cj(), supplierSku: "1760315959086567424 — confirm supplier options", supplierUrl: "https://cjdropshipping.com/product/bag-p-DEF456.html" };
    expect((await quoteShipping("s5", "US", [line], supplierUs)).amount).toBe(700);
    expect(cjQuotes).toHaveBeenCalledWith("CN", null, [{ vid: "LARGE", quantity: 2 }], "US");
  });

  it("gives no delivery days when a supplier has none, instead of inventing them", async () => {
    printfulRate.mockResolvedValue({ method: "STANDARD", amount: 1200, minDays: null, maxDays: null });
    expect(await quoteShipping("s6", "CA", [printed(), cj()], settings)).toEqual({ amount: 1900, minDays: null, maxDays: null });
  });

  it("charges nothing where the store offers free delivery", async () => {
    expect((await quoteShipping("s2", "GB", [printed()], settings)).amount).toBe(0);
  });

  it("refuses to send a product abroad when no supplier can price it", async () => {
    await expect(quoteShipping("s3", "AU", [own()], settings)).rejects.toThrow("Candle can't be delivered to Australia yet");
  });

  it("asks the shopper to retry rather than guess a price abroad", async () => {
    printfulRate.mockRejectedValue(new Error("down"));
    await expect(quoteShipping("s4", "CA", [printed()], settings)).rejects.toThrow("couldn't price delivery to Canada");
  });
});

describe("when a supplier can't price US delivery", () => {
  const THREE = 3;
  let calls = 0;
  /** A $0 saved rate, as new stores start with, and a supplier that is down. */
  function seed(shipping_settings: unknown, supplier: "printful" | "cj" = "printful") {
    seedPhysicalStore();
    Object.assign(state.stores.find((store) => store.id === STORE_ID)!, { shipping_settings });
    const variant = state.product_variants.find((row) => row.id === BLACK)!;
    // A new item each time, since a price that did arrive is reused for ten minutes.
    calls += 1;
    if (supplier === "printful") variant.supplier_sku = `printful:${50000 + calls}`;
    else Object.assign(variant, { supplier_sku: "CJ-SKU", supplier_url: `https://cjdropshipping.com/product/lamp-p-DOWN${calls}.html` });
    expect(state.shipping_rates.some((rate) => rate.amount === 0)).toBe(true);
    printfulRate.mockRejectedValue(new Error("down"));
    cjQuotes.mockRejectedValue(new Error("down"));
  }
  function storefront(freeShipping?: { threshold: number }) {
    seedStorefront({ ...starterSite("Studio", "catalog"), productIds: ["glow-lamp"], ...(freeShipping ? { freeShipping } : {}) });
  }
  const direct = (quantity = 1) => startPhysicalCheckout({ productId: "glow-lamp", variantId: BLACK, quantity, checkoutId: randomUUID(), country: "US" });
  const items = (quantity = 1) => [{ productId: "glow-lamp", variantId: BLACK, quantity }];
  const bag = (quantity = 1) => startCartCheckout(STORE_ID, randomUUID(), items(quantity));
  const charged = () => sessionsCreate.mock.calls[0][0].shipping_options[0].shipping_rate_data.fixed_amount.amount;
  const retry = "couldn't price delivery to the United States just now. Please try again";

  it.each(["printful", "cj"] as const)("asks to retry in direct checkout and starts no payment (%s)", async (supplier) => {
    seed({ usLive: true }, supplier);
    await expect(direct()).rejects.toMatchObject({ status: 503, message: expect.stringContaining(retry) });
    expect(sessionsCreate).not.toHaveBeenCalled();
    expect(state.checkouts).toHaveLength(0);
  });

  it.each(["printful", "cj"] as const)("asks to retry in the bag and starts no payment (%s)", async (supplier) => {
    seed({ usLive: true }, supplier);
    storefront();
    await expect(estimateShipping(STORE_ID, undefined, items(), "US", null)).rejects.toThrow(retry);
    await expect(bag()).rejects.toMatchObject({ status: 503, message: expect.stringContaining(retry) });
    expect(sessionsCreate).not.toHaveBeenCalled();
    expect(state.checkouts).toHaveLength(0);
  });

  it("charges the supplier's price once it answers again", async () => {
    seed({ usLive: true });
    await expect(direct()).rejects.toThrow(retry);
    printfulRate.mockResolvedValue({ method: "STANDARD", amount: 649, minDays: 4, maxDays: 8 });
    await direct();
    expect(charged()).toBe(649);
  });

  it("keeps the store's own rates, in the bag's estimate as at checkout, when supplier prices are off", async () => {
    seed({ countries: { CA: { free: false } } });
    state.shipping_rates.find((rate) => rate.id === "rate-free")!.amount = 450;
    expect((await estimateShipping(STORE_ID, undefined, items(), "US", null)).quote?.amount).toBe(450);
    await direct();
    expect(charged()).toBe(450);
    expect(printfulRate).not.toHaveBeenCalled();
    sessionsCreate.mockClear();
    storefront();
    await bag();
    expect(charged()).toBe(450);
  });

  it("keeps free shipping an order has earned, in direct checkout and the bag", async () => {
    seed({ usLive: true });
    state.workspace_apps.push({ store_id: STORE_ID, app_key: "free_shipping" });
    const product = state.products.find((row) => row.id === "glow-lamp")!;
    product.page = { ...(product.page as Record<string, unknown>), freeShipping: { threshold: 10000 } };
    await direct(THREE);
    expect(charged()).toBe(0);
    await expect(direct(1)).rejects.toThrow(retry);

    sessionsCreate.mockClear();
    storefront({ threshold: 10000 });
    await bag(THREE);
    expect(charged()).toBe(0);
    await expect(bag(1)).rejects.toThrow(retry);
    expect(sessionsCreate).toHaveBeenCalledTimes(1);
  });
});

describe("checkout abroad", () => {
  function seed(shipping_settings: unknown) {
    seedPhysicalStore();
    Object.assign(state.stores.find((store) => store.id === STORE_ID)!, { shipping_settings });
    state.product_variants.find((variant) => variant.id === BLACK)!.supplier_sku = "printful:4012";
  }

  it("charges the supplier's price and accepts only the chosen country's address", async () => {
    seed({ countries: { CA: { free: false } } });
    await startPhysicalCheckout({ productId: "glow-lamp", variantId: BLACK, quantity: 1, checkoutId: randomUUID(), country: "CA" });
    const [params] = sessionsCreate.mock.calls[0];
    expect(params.shipping_address_collection).toEqual({ allowed_countries: ["CA"] });
    expect(params.shipping_options).toHaveLength(1);
    expect(params.shipping_options[0].shipping_rate_data.fixed_amount.amount).toBe(1200);
    expect(state.checkouts[0].physical_snapshot?.country).toBe("CA");
  });

  it("refuses a country the store hasn't switched on", async () => {
    seed({});
    await expect(startPhysicalCheckout({ productId: "glow-lamp", variantId: BLACK, quantity: 1, checkoutId: randomUUID(), country: "GB" }))
      .rejects.toThrow("doesn't deliver to the United Kingdom");
    expect(sessionsCreate).not.toHaveBeenCalled();
  });
});

describe("shipping policy abroad", () => {
  it("names the countries and says how delivery there is priced", () => {
    const doc = buildPolicy("shipping", {
      brand: "Lumora", productName: "Lamp", supportEmail: null, currency: "usd",
      rates: [{ name: "Standard", amount: 0, minDays: 5, maxDays: 9 }],
      abroad: [{ code: "CA", free: false }, { code: "GB", free: true }],
      policies: { sellerName: "Lumora", sellerAddress: "", processingDays: { min: 1, max: 3 }, returnWindowDays: 30, returnShippingPaidBy: "buyer", refundDays: 5, lostParcelDays: 14, responseTime: "within a day", governingLaw: "England", extra: {}, updatedAt: "2026-12-22" } as never,
    });
    expect(doc.intro).toContain("the United States, Canada and the United Kingdom");
    const options = doc.sections.find((section) => section.heading === "Shipping options and delivery times")!;
    expect(options.paragraphs.join(" ")).toContain("For Canada, the delivery price");
    expect(options.paragraphs.join(" ")).toContain("Delivery to the United Kingdom is free.");
  });
});
