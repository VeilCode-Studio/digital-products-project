import { expect, it } from "vitest";
import { customerQuote, sellingPrice } from "../lib/domain-price";

it("charges the approved prices", () => {
  expect([11.9, 1.49, 44].map(sellingPrice)).toEqual([14.99, 3.99, 48.99]);
});
it("always ends in .99 and keeps about $2 or more after the card fee", () => {
  for (let cost = 50; cost < 60_000; cost += 7) {
    const price = Math.round(sellingPrice(cost / 100) * 100), kept = price - cost - (price * 0.0525 + 27);
    expect(price % 100).toBe(99); expect(kept).toBeGreaterThanOrEqual(199.99); expect(kept).toBeLessThan(296);
  }
});
it("leaves a quote without prices as it is", () => {
  expect(customerQuote({ domain: "a.com", available: null })).toEqual({ domain: "a.com", available: null });
});
