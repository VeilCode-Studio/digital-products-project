import { beforeEach, describe, expect, it, vi } from "vitest";

const rate = vi.hoisted(() => vi.fn());
const store = vi.hoisted(() => vi.fn());
vi.mock("../lib/printful", () => ({ printfulShippingRate: rate }));
vi.mock("../lib/catalog", () => ({ getStore: store }));

import { HttpError } from "../lib/http";
import { printfulShippingQuotes } from "../lib/printful-shipping";

let shop = 0;
beforeEach(() => {
  shop += 1; // a new store each time, so saved quotes don't carry over
  rate.mockReset().mockResolvedValue({ method: "STANDARD", amount: 669, minDays: 3, maxDays: 5, customs: false });
  store.mockReset().mockResolvedValue({ shipping_settings: { usLive: true, countries: { CA: { free: true }, GB: { free: false } } } });
});

describe("Printful shipping in the product builder", () => {
  it("passes on Printful's own price and delivery days for one of each size", async () => {
    const result = await printfulShippingQuotes(`s${shop}`, "US", [11, 15]);
    expect(result.quotes).toEqual({ 11: { amount: 669, minDays: 3, maxDays: 5, customs: false }, 15: { amount: 669, minDays: 3, maxDays: 5, customs: false } });
    expect(rate).toHaveBeenCalledWith(`s${shop}`, "US", [{ catalogVariantId: 11, quantity: 1 }]);
  });

  it("never fills in a size Printful won't deliver", async () => {
    rate.mockImplementation(async (_store, _country, items) => {
      if (items[0].catalogVariantId === 15) throw new HttpError(400, "No rates could be calculated for the request");
      return { method: "STANDARD", amount: 519, minDays: null, maxDays: null, customs: true };
    });
    expect((await printfulShippingQuotes(`s${shop}`, "GB", [11, 15])).quotes).toEqual({ 11: { amount: 519, minDays: null, maxDays: null, customs: true }, 15: null });
  });

  it("reports an outage instead of a price, and asks again next time", async () => {
    rate.mockRejectedValueOnce(new HttpError(502, "Printful didn't respond. Please try again."));
    await expect(printfulShippingQuotes(`s${shop}`, "US", [11])).rejects.toThrow("Printful didn't respond");
    expect((await printfulShippingQuotes(`s${shop}`, "US", [11])).quotes[11]?.amount).toBe(669);
  });

  it("says who pays, from the store's shipping settings", async () => {
    const paidBy = async (country: string) => (await printfulShippingQuotes(`s${shop}`, country, [11])).paidBy;
    expect([await paidBy("US"), await paidBy("CA"), await paidBy("GB"), await paidBy("AU")]).toEqual(["buyer", "store", "buyer", "off"]);
    store.mockResolvedValue({ shipping_settings: undefined });
    expect(await paidBy("US")).toBe("own-rate");
  });

  it("refuses countries and sizes it can't price", async () => {
    await expect(printfulShippingQuotes("s", "FR", [11])).rejects.toThrow("Choose a country");
    await expect(printfulShippingQuotes("s", "US", ["x"])).rejects.toThrow("Choose the sizes");
    await expect(printfulShippingQuotes("s", "US", [])).rejects.toThrow("Choose the sizes");
  });
});
