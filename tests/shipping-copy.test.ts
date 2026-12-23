import { describe, expect, it } from "vitest";
import { copyFor, fitsDestination, sectionFor } from "@/lib/shipping-copy";
import { arrivalDays, businessDays, checkoutEstimate } from "@/lib/delivery-days";
import type { Section } from "@/lib/store-page";

const CA = { country: "CA", free: false } as const, US = { country: "US", free: false } as const;

describe("shipping words for the shopper's country", () => {
  it.each([
    "US shipping $8.06", "Estimated transit: 7–13 business days", "Free US shipping", "Free shipping on every US order",
    "Free shipping over $50", "Ships from the US", "Arrives in 5 to 9 days", "Shipping to the United States", "3-day delivery",
    "We don't ship internationally", "Domestic shipping only",
  ])("leaves out %s abroad, and keeps it in the US", (text) => {
    expect(fitsDestination(text, CA)).toBe(false);
    expect(fitsDestination(text, US)).toBe(true);
  });
  it.each([
    "Secure checkout", "30-day returns", "Printed to order", "Ships in 24 hours", "Ships worldwide in 5–9 days",
    "We ship to the US and Canada", "Free returns within 30 days of delivery", "Made in the USA", "Contact us about shipping",
    "SHIPPING QUESTIONS? CONTACT US", "Shipping calculated at checkout",
  ])("keeps %s abroad", (text) => { expect(fitsDestination(text, CA)).toBe(true); });
  it("keeps a free-shipping badge only where the store pays for delivery", () => {
    expect(fitsDestination("Free shipping", CA)).toBe(false);
    expect(fitsDestination("Free shipping", { country: "CA", free: true })).toBe(true);
  });
  it("drops only the sentences about the US", () => {
    expect(copyFor("New season is here · Free US shipping", CA)).toBe("New season is here");
    expect(copyFor("Free US shipping · New season is here", CA)).toBe("New season is here");
    expect(copyFor("We pack by hand. U.S. orders ship free. Returns are easy.", CA)).toBe("We pack by hand. Returns are easy.");
  });
});

describe("page sections abroad", () => {
  const guarantee = (title: string, text: string): Section => ({ id: "g", type: "guarantee", enabled: true, data: { title, text } });
  it("removes a US shipping section and keeps a returns one", () => {
    expect(sectionFor(guarantee("Shipping to the United States", "CJPacket: $8.06. Processing time is additional."), CA)).toBeNull();
    expect(sectionFor(guarantee("Shipping and returns", ""), CA)).toBeNull();
    const kept = guarantee("Made for your everyday", "Printed to order. Review shipping options at checkout.");
    expect(sectionFor(kept, CA)).toEqual(kept);
    expect(sectionFor(guarantee("Shipping to the United States", "x"), US)).not.toBeNull();
  });
  it("removes US shipping questions and leaves the others", () => {
    const faq: Section = { id: "f", type: "faq", enabled: true, data: { title: "FAQ", items: [
      { question: "What is the estimated US transit time?", answer: "Supplier estimate: 15 to 20 days." },
      { question: "Where can it be delivered?", answer: "To the United States. More soon." },
      { question: "What is it made of?", answer: "Linen." },
    ] } };
    const local = sectionFor(faq, CA);
    expect(local?.type === "faq" && local.data.items.map((item) => item.question)).toEqual(["What is it made of?"]);
  });
});

describe("arrival estimates", () => {
  it("adds processing to transit, and gives nothing without a transit figure", () => {
    expect(arrivalDays({ minDays: 4, maxDays: 7 }, { min: 1, max: 3 })).toEqual({ min: 5, max: 10 });
    expect(arrivalDays({ minDays: null, maxDays: null }, { min: 1, max: 3 })).toBeNull();
    expect(arrivalDays({ minDays: 0, maxDays: 0 }, { min: 1, max: 3 })).toBeNull();
    expect(arrivalDays({ minDays: 4, maxDays: 7 }, null)).toBeNull();
    expect(checkoutEstimate({ minDays: 0, maxDays: 0 }, { min: 1, max: 3 })).toEqual({});
    expect(businessDays({ min: 5, max: 10 })).toBe("5–10 business days");
  });
});
