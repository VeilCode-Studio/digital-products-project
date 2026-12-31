import { describe, expect, it } from "vitest";
import { findCjVariant, sameChoices, splitCjOptions, type CjVariant } from "../lib/cj-options";
import { deliveryCharged, marginBothWays, unitMargin, whoPays } from "../lib/unit-margin";
import { applyCjOptions, cjChanges } from "../components/store-editor/cj-draft";
import type { Draft, VariantDraft } from "../components/store-editor/draft";

const URL = "https://cjdropshipping.com/product/dress-p-PID1.html";
const cj = (label: string, options: Record<string, string>, extra: Partial<CjVariant> = {}): CjVariant =>
  ({ vid: `vid-${label}`, sku: `CJ-${label}`, label, options, image: `https://cf.cjdropshipping.com/${label}.jpg`, cost: 597, weight: 320, size: [280, 250, 30], stock: 10, usStock: 0, parcel: "a", ...extra });
const all = [cj("Khaki-S", { Color: "Khaki", Size: "S" }), cj("Khaki-M", { Color: "Khaki", Size: "M" }), cj("Black-S", { Color: "Black", Size: "S" })];
const variant = (options: Record<string, string>, extra: Partial<VariantDraft> = {}): VariantDraft =>
  ({ id: crypto.randomUUID(), options, price: "49", compareAt: "", sku: "MINE", image: "mine.webp", supplierUrl: URL, supplierSku: "", active: true, stock: "7", stockSeen: 7, cost: "", costSeen: null, shipping: "", shippingSeen: null, costSource: null, ...extra });
const draft = (variants: VariantDraft[], options: Draft["options"] = []) => ({ variants, options, page: { version: 1, sections: [] } }) as unknown as Draft;

describe("reading CJ's options", () => {
  it("splits colour and size, and leaves a single version without options", () => {
    expect(splitCjOptions(["Color", "Size"], ["Khaki-2XL", "Light Blue-S"])).toEqual([{ Color: "Khaki", Size: "2XL" }, { Color: "Light Blue", Size: "S" }]);
    expect(splitCjOptions(["Color"], ["Black", "Wine Red"])).toEqual([{ Color: "Black" }, { Color: "Wine Red" }]);
    expect(splitCjOptions(["Color"], ["Black"])).toEqual([{}]);
  });
  it("keeps CJ's own text rather than guessing where to split", () => {
    expect(splitCjOptions(["Color", "Size"], ["T-shirt-S", "Black-M"])).toEqual([{ Option: "T-shirt-S" }, { Option: "Black-M" }]);
    expect(splitCjOptions(["Color"], ["Black", "black"])).toEqual([{ Color: "Black" }, { Color: "black (2)" }]);
  });
  it("matches by SKU or id, or by the same choices in any order", () => {
    expect(findCjVariant(all, " cj-khaki-m ")?.label).toBe("Khaki-M");
    expect(findCjVariant(all, "vid-Black-S")?.label).toBe("Black-S");
    expect(findCjVariant(all, "confirm size before launch")).toBeNull();
    expect(sameChoices(all, { size: "s", Colour: "black" })?.label).toBe("Black-S");
    expect(sameChoices(all, { Color: "Khaki" })).toBeNull();
    expect(sameChoices(all, {})).toBeNull();
  });
});

describe("using CJ's options in a product", () => {
  it("turns a product without choices into real ones and keeps its id, price and stock on the first", () => {
    const only = variant({}, { supplierSku: "confirm size/color before launch" });
    const next = applyCjOptions(draft([only]), all, all, URL, { [all[1].image!]: "copied.webp" });
    expect(next.options).toEqual([{ name: "Color", values: ["Khaki", "Black"] }, { name: "Size", values: ["S", "M"] }]);
    expect(next.variants.map((v) => v.supplierSku)).toEqual(["CJ-Khaki-S", "CJ-Khaki-M", "CJ-Black-S"]);
    expect(next.variants[0]).toMatchObject({ id: only.id, price: "49", stock: "7", sku: "MINE" });
    expect(next.variants[1]).toMatchObject({ price: "49", stock: "", stockSeen: null, sku: "", image: "copied.webp", supplierUrl: URL });
    expect(new Set(next.variants.map((v) => v.id)).size).toBe(3);
  });
  it("keeps the merchant's own options, says what goes, and ignores a SKU shared by several", () => {
    const black = variant({ Colour: "Black", Size: "S" }, { price: "55", supplierSku: "CJ-Khaki-S" }), tan = variant({ Colour: "Tan", Size: "S" }, { supplierSku: "CJ-Khaki-S" });
    const before = draft([black, tan], [{ name: "Colour", values: ["Black", "Tan"] }, { name: "Size", values: ["S"] }]);
    expect(cjChanges(before, all, all)).toMatchObject({ added: 2, kept: 1, removed: [{ id: tan.id }] });
    const next = applyCjOptions(before, all, all, URL);
    expect(next.variants.find((v) => v.id === black.id)).toMatchObject({ price: "55", options: { Colour: "Black", Size: "S" }, supplierSku: "CJ-Black-S" });
    expect(applyCjOptions(before, [], all, URL)).toBe(before);
  });
});

describe("who pays delivery", () => {
  const settings = { usLive: true, countries: { CA: { free: true }, GB: { free: false } } };
  it("follows each workspace's settings", () => {
    expect([whoPays(settings, "US"), whoPays(settings, "US", true), whoPays(settings, "CA"), whoPays(settings, "GB"), whoPays(settings, "AU")]).toEqual(["buyer", "store", "store", "buyer", "off"]);
    expect(whoPays({ usLive: false, countries: {} }, "US")).toBe("own-rate");
    expect(deliveryCharged({ paidBy: "own-rate", ownRate: 499 }, 669)).toBe(499);
  });
  it("counts shipping only when the store pays it, and shows the other way too", () => {
    // An $18.99 mug that costs $6.95 and ships for $6.69.
    const live = marginBothWays(1899, 695, 669, { paidBy: "buyer", ownRate: null });
    expect(live.now.profit).toBe(1899 - 695 - (Math.round(2568 * 0.029) + 30));
    expect(live.other!.profit).toBe(1899 - 695 - 669 - 85);
    expect(live.otherPays).toBe("store");
    expect(marginBothWays(1899, 695, 669, { paidBy: "store", ownRate: null }).otherPays).toBe("buyer");
    expect(marginBothWays(1899, 695, null, { paidBy: "own-rate", ownRate: 500 })).toMatchObject({ now: unitMargin(1899, 695, null), other: null });
  });
});
