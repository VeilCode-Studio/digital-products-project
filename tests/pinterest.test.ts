import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  NEW_FROM_ZERO, PRODUCT_TYPES, TAG_ID, VERIFY_CODE, AD_ACCOUNT_ID, growthLabel, growthTitle, productFits, productTypesForCategory,
  protectedTerms, seasonalNote, verifyCodeFrom,
} from "../lib/pinterest-shared";
import { pinterestTagLoader } from "../lib/pinterest-tag";
import { pinterestCheckoutEvent } from "../lib/pinterest";
import type { Order } from "../lib/database.types";
import type { AdAttribution, Checkout } from "../lib/catalog.types";

const sha = (value: string) => createHash("sha256").update(value).digest("hex");

describe("trend growth labels", () => {
  it("shows Pinterest's 'from nothing' value as New, never as a percentage", () => {
    expect(growthLabel(NEW_FROM_ZERO)).toBe("New");
    expect(growthLabel(25000)).toBe("New");
    expect(growthTitle(NEW_FROM_ZERO)).toMatch(/almost no searches/);
    expect(growthTitle(40)).toBeUndefined();
  });
  it("signs real percentages and dashes missing ones", () => {
    expect(growthLabel(42)).toBe("+42%");
    expect(growthLabel(-8)).toBe("-8%");
    expect(growthLabel(0)).toBe("0%");
    expect(growthLabel(null)).toBe("—");
    expect(growthLabel(undefined)).toBe("—");
    expect(growthLabel(Number.NaN)).toBe("—");
  });
});

describe("product fits", () => {
  it("puts a product the search names first, and says why", () => {
    const fits = productFits("funny cat mug gift");
    expect(fits[0].type.key).toBe("mug");
    expect(fits[0].reason).toMatch(/names/);
  });
  it("labels interest defaults as a suggestion, not a measured fit", () => {
    const fits = productFits("cottagecore aesthetic", "HOME_DECOR");
    expect(fits.length).toBeGreaterThan(0);
    for (const fit of fits) expect(fit.reason).toMatch(/suggestion, not a measured fit/);
  });
  it("falls back to common formats with no interest", () => {
    expect(productFits("sunset vibes").map((f) => f.type.key)).toEqual(["tshirt", "mug", "poster"]);
  });
  it("every product type has supplier search terms", () => {
    for (const type of PRODUCT_TYPES) { expect(type.printful.length).toBeGreaterThan(1); expect(type.cj.length).toBeGreaterThan(1); }
  });
  it("maps category keys to product types only when one is listed", () => {
    expect(productTypesForCategory("NO_SUCH_CATEGORY")).toEqual([]);
    const listed = PRODUCT_TYPES.find((t) => t.categories.length)!;
    expect(productTypesForCategory(listed.categories[0]).map((t) => t.key)).toContain(listed.key);
  });
});

describe("protected terms", () => {
  it("flags trademarks and characters, case and accent tolerant", () => {
    expect(protectedTerms("Taylor Swift Eras Tour shirt")).toEqual(expect.arrayContaining(["taylor swift", "eras tour"]));
    expect(protectedTerms("POKÉMON birthday")).not.toEqual([]);
    expect(protectedTerms("disney princess mug")).toContain("disney");
  });
  it("leaves generic searches alone", () => {
    for (const keyword of ["christmas sweater", "dog mom shirt", "minimalist wall art"]) expect(protectedTerms(keyword)).toEqual([]);
  });
});

describe("seasonal note", () => {
  const week = (i: number) => new Date(Date.UTC(2025, 11, 1) + i * 7 * 86_400_000).toISOString().slice(0, 10);
  const series = (values: number[]) => values.map((value, i) => ({ date: week(i), value }));
  it("needs enough history", () => {
    expect(seasonalNote(series([1, 2, 3]))).toBeNull();
  });
  it("says higher when last year's coming weeks beat the latest four", () => {
    const values = [...Array(8).fill(80), ...Array(40).fill(30), ...Array(4).fill(20)];
    const note = seasonalNote(series(values))!;
    expect(note.direction).toBe("higher");
    expect(note.ahead).toBe(80);
    expect(note.recent).toBe(20);
    expect(note.peak).toBe(week(0));
  });
  it("says lower, similar, and gives up on an all-zero curve", () => {
    expect(seasonalNote(series([...Array(8).fill(10), ...Array(40).fill(50), ...Array(4).fill(60)]))!.direction).toBe("lower");
    expect(seasonalNote(series(Array(52).fill(50)))!.direction).toBe("similar");
    expect(seasonalNote(series(Array(52).fill(0)))).toBeNull();
  });
});

describe("settings validation", () => {
  it("accepts a whole pasted meta tag or just the code", () => {
    expect(verifyCodeFrom('<meta name="p:domain_verify" content="a1b2c3d4e5f6"/>')).toBe("a1b2c3d4e5f6");
    expect(verifyCodeFrom("  a1b2c3d4e5f6 ")).toBe("a1b2c3d4e5f6");
    expect(VERIFY_CODE.test(verifyCodeFrom("<meta content='abc\"/><script>'>"))).toBe(false);
  });
  it("only digits for tag and ad account ids", () => {
    expect(TAG_ID.test("2612345678901")).toBe(true);
    expect(TAG_ID.test("26123456789\"01")).toBe(false);
    expect(AD_ACCOUNT_ID.test("549765432109")).toBe(true);
    expect(AD_ACCOUNT_ID.test("12")).toBe(false);
  });
});

describe("tag loader", () => {
  it("refuses anything but a numeric tag id, so nothing can be injected", () => {
    expect(pinterestTagLoader("")).toBe("");
    expect(pinterestTagLoader("123\");alert(1);//")).toBe("");
    expect(pinterestTagLoader("abcdefghijk")).toBe("");
  });
  it("loads Pinterest's base code only after the opt-out and GPC check, and replays queued events", () => {
    const code = pinterestTagLoader("2612345678901");
    expect(code.indexOf("globalPrivacyControl")).toBeGreaterThan(-1);
    expect(code.indexOf("globalPrivacyControl")).toBeLessThan(code.indexOf("s.pinimg.com/ct/core.js"));
    expect(code).toContain('pintrk("load","2612345678901")');
    expect(code).toContain("__stPinPending");
  });
  it("does nothing in a browser that sends Global Privacy Control", () => {
    const w: Record<string, unknown> = {};
    const d = { cookie: "", createElement: () => { throw new Error("should not load"); }, getElementsByTagName: () => [] };
    new Function("window", "document", "navigator", pinterestTagLoader("2612345678901"))(w, d, { globalPrivacyControl: true });
    expect(w.pintrk).toBeUndefined();
    new Function("window", "document", "navigator", pinterestTagLoader("2612345678901"))(w, { ...d, cookie: "st_ads_optout=1" }, {});
    expect(w.pintrk).toBeUndefined();
  });
});

describe("conversions event", () => {
  const checkout = {
    id: "chk_123", amount: 4500, attribution: null,
    cart_snapshot: { storefrontId: "sf1", currency: "usd", lines: [
      { productId: "p1", variantId: "v1", name: "Cat mug", unitAmount: 1500, quantity: 2 },
      { productId: "p2", variantId: null, name: "Poster", unitAmount: 1500, quantity: 1 },
    ] },
  } as unknown as Checkout;
  const order = {
    id: "ord_9", created_at: "2026-12-19T10:00:00.000Z", email: " Buyer@Example.com ", customer_name: "Ada King Lovelace",
    currency: "usd", amount_total: 4500,
    shipping_address: { city: "San José", state: "CA", postal_code: "95112-1234", country: "US", phone: "(555) 555-0100" },
  } as unknown as Order;
  const attribution = { pinterest: true, epik: "dj0yJnU9abc", ip: "203.0.113.7", userAgent: "Mozilla/5.0", url: "https://shop.example/sites/sf1/p/cat-mug" } as AdAttribution;

  it("uses the checkout id as event id, to match the browser tag", () => {
    const event = pinterestCheckoutEvent(checkout, order, attribution, "https://shop.example").data[0];
    expect(event.event_id).toBe("chk_123");
    expect(event.event_name).toBe("checkout");
    expect(event.action_source).toBe("web");
    expect(event.event_time).toBe(Math.floor(Date.parse(order.created_at) / 1000));
    expect(event.event_source_url).toBe(attribution.url);
  });
  it("hashes personal data, normalised, and never sends it in clear", () => {
    const event = pinterestCheckoutEvent(checkout, order, attribution, "https://shop.example").data[0];
    expect(event.user_data.em).toEqual([sha("buyer@example.com")]);
    expect(event.user_data.fn).toEqual([sha("ada")]);
    expect(event.user_data.ln).toEqual([sha("king lovelace")]);
    expect(event.user_data.zp).toEqual([sha("95112")]);
    expect(event.user_data.country).toEqual([sha("us")]);
    expect(event.user_data.click_id).toBe("dj0yJnU9abc");
    const body = JSON.stringify(event);
    for (const clear of ["Buyer@Example.com", "buyer@example.com", "Lovelace", "95112", "555"]) expect(body).not.toContain(clear);
  });
  it("sends money as strings and variant ids as content ids, matching the feed", () => {
    const event = pinterestCheckoutEvent(checkout, order, attribution, "https://shop.example").data[0];
    expect(event.custom_data.value).toBe("45.00");
    expect(event.custom_data.currency).toBe("USD");
    expect(event.custom_data.order_id).toBe("ord_9");
    expect(event.custom_data.num_items).toBe(3);
    expect(event.custom_data.content_ids).toEqual(["v1", "p2"]);
    expect(event.custom_data.contents[0]).toMatchObject({ id: "v1", item_price: "15.00", quantity: 2 });
  });
  it("leaves out what it doesn't have", () => {
    const bare = pinterestCheckoutEvent(checkout, { ...order, customer_name: null, shipping_address: null } as unknown as Order, {} as AdAttribution, "https://shop.example").data[0];
    expect(bare.user_data).not.toHaveProperty("fn");
    expect(bare.user_data).not.toHaveProperty("click_id");
    expect(bare.user_data).not.toHaveProperty("client_ip_address");
    expect(bare.event_source_url).toBe("https://shop.example");
  });
});
