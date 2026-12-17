import { describe, expect, it } from "vitest";
import { suggestedStripeCountry } from "../lib/stripe-countries";

describe("the business country suggested for Stripe", () => {
  it("comes from the visitor's location, whatever its case", () => {
    expect(suggestedStripeCountry("GB")).toBe("GB");
    expect(suggestedStripeCountry(" us ")).toBe("US");
  });

  it("is left empty where Stripe isn't offered or the location is unknown", () => {
    expect(suggestedStripeCountry("UG")).toBeUndefined();
    expect(suggestedStripeCountry("")).toBeUndefined();
    expect(suggestedStripeCountry(null)).toBeUndefined();
    expect(suggestedStripeCountry(undefined)).toBeUndefined();
    expect(suggestedStripeCountry("XX")).toBeUndefined();
  });
});
