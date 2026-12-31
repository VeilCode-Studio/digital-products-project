import { describe, expect, it } from "vitest";
import { copyFor, fitsDestination, sectionFor, usDestination, wrongPrice } from "../lib/shipping-copy";
import { correctDelivery, parseDeliveryAnswer, typedDelivery } from "../lib/delivery-text";

const FREE = { prices: [0], freeFrom: null }, LIVE = { prices: null, freeFrom: null }, OWN = { prices: [488], freeFrom: null }, GOAL = { prices: [595], freeFrom: 5000 };
/** The live Peach Marble Claw Clip, word for word. */
const clip = () => ({ tagline: "Hold it all.", page: { version: 1, sections: [
  { id: "hero", type: "hero", enabled: true, data: { headline: "", subheadline: "", media: [{ path: "a/b.jpg", alt: "Ships free $9" }], highlights: [], badges: ["US shipping $4.88", "Estimated transit: 5–11 business days", "Secure checkout"], offers: [] } },
  { id: "ship", type: "guarantee", enabled: true, data: { title: "Shipping to the United States", text: "CJPacket Super Pure Electricity: $4.88. Estimated transit after dispatch: 5–11 business days. Supplier quote checked 27 December 2026. Processing time is additional." } },
  { id: "faq", type: "faq", enabled: true, data: { title: "FAQ", items: [{ question: "What does delivery cost?", answer: "$4.88 to any US address." }, { question: "What is it made of?", answer: "Acetate." }] } },
] } });

describe("a typed US delivery price", () => {
  it.each([
    ["US shipping $4.88", FREE], ["US shipping $4.88", LIVE], ["US shipping $5", OWN], ["CJPacket Super Pure Electricity: $4.88", FREE], ["Free US shipping", OWN], ["Free US shipping", LIVE],
    ["Free shipping over $50", OWN], ["Free shipping over $50", FREE], ["Free shipping over $75", GOAL], ["Flat $6 shipping, free over $50", GOAL],
  ])("%s is held back when the setting says otherwise", (text, us) => {
    expect(wrongPrice(text, us)).toBe(true);
    expect(fitsDestination(text, usDestination({ us }))).toBe(false);
  });
  it.each([
    ["US shipping $4.88", OWN], ["Free US shipping", FREE], ["Free shipping over $50", GOAL], ["$5.95 shipping, free over $50", GOAL], ["Estimated transit: 5–11 business days", FREE], ["Secure checkout", LIVE],
    ["$5 off your next order", FREE], ["Free returns within 30 days of delivery", LIVE], ["Return shipping costs $5", FREE], ["Feel free to ask about shipping", OWN], ["Shipping to Canada is $9", FREE],
    ["Hands-free, delivered to your door", LIVE], ["Free gift with every delivery", OWN], ["Tracked delivery, insured up to $100", FREE], ["Shipping calculated at checkout", FREE],
  ])("%s stays", (text, us) => { expect(wrongPrice(text, us)).toBe(false); });

  it("leaves the shopper with the setting alone, and keeps the days that still hold", () => {
    const [hero, shipping, faq] = clip().page.sections.map((section) => sectionFor(section as never, usDestination({ us: FREE })));
    expect(hero).toMatchObject({ data: { badges: ["Estimated transit: 5–11 business days", "Secure checkout"] } });
    expect(shipping).toMatchObject({ data: { title: "Shipping to the United States", text: "Estimated transit after dispatch: 5–11 business days. Processing time is additional." } });
    expect(faq).toMatchObject({ data: { items: [{ question: "What is it made of?" }] } });
    expect(JSON.stringify([hero, shipping, faq])).not.toContain("4.88");
    expect(copyFor("New in · US shipping $4.88 · Made by hand", usDestination({ us: FREE }))).toBe("New in · Made by hand");
  });
  it("shows the text as typed while it is true", () => {
    for (const section of clip().page.sections) expect(sectionFor(section as never, usDestination({ us: OWN }))).toEqual(section);
  });
});

describe("offering the merchant a correction", () => {
  it("finds each one, says where it is and how it could read", () => {
    expect(typedDelivery(clip(), FREE).map(({ where, was, now }) => [where, was.slice(0, 24), now])).toEqual([
      ["Trust badges", "US shipping $4.88", "Free US shipping"],
      ["Guarantee and shipping", "CJPacket Super Pure Elec", "US shipping is free. Estimated transit after dispatch: 5–11 business days. Processing time is additional."],
      ["FAQ", "$4.88 to any US address.", "US shipping is free."],
    ]);
    expect(typedDelivery(clip(), OWN)).toEqual([]);
  });
  it("gives the new price, or takes the text away where the supplier's live price decides", () => {
    expect(typedDelivery(clip(), { prices: [595, 995], freeFrom: null })[0].now).toBe("US shipping from $5.95");
    const live = typedDelivery(clip(), LIVE);
    expect(live[0].now).toBe("");
    expect(live[2]).toMatchObject({ now: "US shipping is calculated at checkout.", required: true });
  });
  it("writes only what was agreed, and leaves nothing to find afterwards", () => {
    for (const us of [FREE, LIVE, GOAL]) {
      const before = clip(), after = correctDelivery(before, typedDelivery(before, us));
      expect(typedDelivery(after, us)).toEqual([]);
      expect(before).toEqual(clip());
      expect((after.page.sections[2].data as { items: unknown[] }).items).toHaveLength(2);
    }
    const [badge] = typedDelivery(clip(), LIVE), moved = clip();
    expect(correctDelivery(clip(), [badge]).page.sections[0].data.badges).toEqual(["Estimated transit: 5–11 business days", "Secure checkout"]);
    moved.page.sections[0].data.badges![0] = "Changed since";
    expect(correctDelivery(moved, [badge])).toEqual(moved);
  });
  it("doesn't repeat a badge that already says it", () => {
    const page = clip(); page.page.sections[0].data.badges = ["Free US shipping", "US shipping $4.88", "Delivery $5"];
    expect(typedDelivery(page, FREE).slice(0, 2).map((item) => item.now)).toEqual(["", ""]);
  });
  it("reads an answer strictly", () => {
    expect(parseDeliveryAnswer(undefined)).toBeNull();
    expect(parseDeliveryAnswer({ corrections: [] })).toEqual([]);
    expect(parseDeliveryAnswer({ corrections: [{ productId: "a", path: ["page", "__proto__"], was: "x", now: "y" }, { productId: "a", path: ["policies"], was: "x", now: "y" }, { productId: "a", path: ["tagline"], was: "x", now: "y" }] })).toHaveLength(1);
  });
});
