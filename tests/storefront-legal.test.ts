import { describe, expect, it } from "vitest";
import { LEGAL_KINDS } from "../lib/site-legal";
import { storefrontLegalDocument, storefrontLegalTitles, type PhysicalTerms, type StorefrontGoods } from "../lib/storefront-legal";
import { parseStorePolicies } from "../lib/store-policies";

const policies = (overrides: Record<string, unknown> = {}) => parseStorePolicies({
  version: 1, sellerName: "Quiet Co", sellerAddress: "", processingDays: { min: 2, max: 5 }, returnWindowDays: 0,
  returnShippingPaidBy: "customer", refundDays: 5, lostParcelDays: 14, responseTime: "", governingLaw: "England and Wales",
  extra: {}, updatedAt: "2026-12-22", ...overrides,
});
const item = (name: string, overrides: Record<string, unknown> = {}): PhysicalTerms => ({
  name, currency: "usd", rates: [{ name: "Express", amount: 995, minDays: 4, maxDays: 6 }], policies: policies(overrides),
});
const goods = (terms: PhysicalTerms[], digital = false): StorefrontGoods => ({ digital, physical: true, terms });
const text = (kind: (typeof LEGAL_KINDS)[number], value: StorefrontGoods) => {
  const doc = storefrontLegalDocument(kind, { store: "Quiet Co", support: "help@quiet.example", goods: value });
  return [doc.title, doc.intro, ...doc.sections.flatMap((section) => [section.heading, ...section.paragraphs, ...(section.table ?? []).flat()])].join("\n");
};

describe("storefront help and legal pages", () => {
  it("never mentions downloads when the storefront only ships goods", () => {
    for (const kind of LEGAL_KINDS) {
      expect(text(kind, goods([item("Hoodie")]))).not.toMatch(/download link|digital|downloaded|licence/i);
      expect(text(kind, goods([]))).not.toMatch(/download link|digital|licence/i);
    }
  });

  it("puts shipping rates and returns on the Shipping & returns page", () => {
    const page = text("refunds", goods([item("Hoodie")]));
    expect(page).toContain("Shipping & returns");
    expect(page).toContain("Express");
    expect(page).toContain("$9.95");
    expect(page).toContain("2–5 business days");
    expect(page).toContain("How to start a return");
  });

  it("names the store, not the product, as the seller", () => {
    expect(text("terms", goods([item("Hoodie")]))).toContain("Quiet Co is the seller.");
    expect(text("terms", goods([item("Hoodie", { sellerName: "A. Person" })]))).toContain("Quiet Co is operated by A. Person.");
  });

  it("says which products each policy covers when they differ", () => {
    const page = text("refunds", goods([item("Hoodie"), item("Mug", { returnWindowDays: 30 })]));
    expect(page).toContain("Changed your mind: Mug");
    expect(page).toContain("Processing time: Hoodie");
  });

  it("keeps download terms for digital products, alongside physical ones when both are sold", () => {
    const digitalOnly: StorefrontGoods = { digital: true, physical: false, terms: [] };
    expect(text("terms", digitalOnly)).toContain("Our products are digital files");
    expect(storefrontLegalTitles(digitalOnly).refunds).toBe("Refund policy");
    expect(text("terms", goods([item("Hoodie")], true))).toContain("Your licence");
    expect(text("refunds", goods([item("Hoodie")], true))).toContain("Digital downloads: when we refund");
  });
});
