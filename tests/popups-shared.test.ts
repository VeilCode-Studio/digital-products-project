import { describe, expect, it } from "vitest";
import {
  campaignRunning, campaignState, choosePopup, DEFAULT_RULES, fromTemplate, frequencyAllows, liveProblems, normalizeContent, normalizeRules,
  pageMatches, POPUP_TEMPLATES, validTarget,
} from "@/lib/popups-shared";

const NOW = Date.parse("2026-12-19T12:00:00Z");
const DAY = 86_400_000;

describe("pop-up templates", () => {
  it("fills every template in with dates and valid content", () => {
    for (const t of POPUP_TEMPLATES) {
      const filled = fromTemplate(t.key, NOW);
      expect(normalizeContent(filled.content)).toEqual(filled.content);
      expect(normalizeRules(filled.rules)).toEqual(filled.rules);
      expect(filled.content.heading.length).toBeGreaterThan(0);
      if (t.seasonEnd) expect(filled.endsAt).not.toBeNull();
      else if (t.days) expect(Date.parse(filled.endsAt!) - NOW).toBe(t.days * DAY);
      else expect(filled.endsAt).toBeNull();
    }
  });
  it("ends Christmas on the 26th while it is ahead, otherwise after the suggested days", () => {
    expect(fromTemplate("christmas", NOW).endsAt).toBe("2026-12-26T00:00:00.000Z");
    const late = Date.parse("2026-12-25T12:00:00Z");
    expect(Date.parse(fromTemplate("christmas", late).endsAt!) - late).toBe(21 * DAY);
    const autumn = Date.parse("2026-11-01T00:00:00Z");
    expect(fromTemplate("christmas", autumn).endsAt).toBe("2026-12-26T00:00:00.000Z");
  });
  it("falls back to a blank custom pop-up", () => {
    expect(fromTemplate("nope", NOW)).toMatchObject({ template: "custom", name: "New pop-up", endsAt: null });
  });
});

describe("validation", () => {
  it("cleans content and keeps positions that fit the layout", () => {
    const c = normalizeContent({ layout: "bar", position: "bottom-left", heading: "  Hello   there ", theme: "neon", colors: { background: "red" }, imagePath: "../x.png", buttonTarget: "javascript:alert(1)", productId: "nope" });
    expect(c).toMatchObject({ layout: "bar", position: "top", heading: "Hello there", theme: "brand", imagePath: null, buttonTarget: "shop", productId: null });
    expect(c.colors.background).toBe("#ffffff");
    expect(normalizeContent({ layout: "slide", position: "bottom-left" }).position).toBe("bottom-left");
  });
  it("accepts only safe button targets", () => {
    expect(validTarget("product:abc-123")).toBe("product:abc-123");
    expect(validTarget("/collections/sale")).toBe("/collections/sale");
    expect(validTarget("https://example.com/x")).toBe("https://example.com/x");
    expect(validTarget("http://example.com")).toBe("shop");
    expect(validTarget("//evil.com")).toBe("shop");
  });
  it("clamps rules", () => {
    expect(normalizeRules({ delaySeconds: 999, scrollPercent: 0, frequency: "always", productIds: ["x", "11111111-1111-1111-1111-111111111111"] }))
      .toMatchObject({ delaySeconds: 120, scrollPercent: 5, frequency: "day", productIds: ["11111111-1111-1111-1111-111111111111"] });
  });
  it("lists what keeps a campaign from going live", () => {
    const content = normalizeContent({ heading: "", offer: "code", countdown: true });
    expect(liveProblems({ content, discount_code: null, starts_at: null, ends_at: null }, NOW)).toHaveLength(3);
    expect(liveProblems({ content: normalizeContent({ heading: "Hi", offer: "email" }), discount_code: null, starts_at: null, ends_at: null }, NOW)).toEqual([]);
    expect(liveProblems({ content: normalizeContent({ heading: "Hi" }), discount_code: null, starts_at: null, ends_at: new Date(NOW - 1).toISOString() }, NOW)).toHaveLength(1);
  });
});

describe("scheduling", () => {
  const at = (offset: number | null) => (offset === null ? null : new Date(NOW + offset).toISOString());
  it("runs only when live and inside its dates", () => {
    expect(campaignRunning({ status: "live", starts_at: at(-DAY), ends_at: at(DAY) }, NOW)).toBe(true);
    expect(campaignRunning({ status: "live", starts_at: at(DAY), ends_at: null }, NOW)).toBe(false);
    expect(campaignRunning({ status: "live", starts_at: null, ends_at: at(-1) }, NOW)).toBe(false);
    expect(campaignRunning({ status: "paused", starts_at: null, ends_at: null }, NOW)).toBe(false);
  });
  it("names the state", () => {
    expect(campaignState({ status: "live", starts_at: at(DAY), ends_at: null }, NOW)).toBe("Scheduled");
    expect(campaignState({ status: "live", starts_at: null, ends_at: at(-1) }, NOW)).toBe("Ended");
    expect(campaignState({ status: "live", starts_at: null, ends_at: null }, NOW)).toBe("Running");
    expect(campaignState({ status: "draft", starts_at: null, ends_at: null }, NOW)).toBe("Draft");
  });
});

describe("display rules", () => {
  const rules = (patch: Partial<typeof DEFAULT_RULES>) => ({ ...DEFAULT_RULES, ...patch });
  it("matches pages and never covers order pages", () => {
    expect(pageMatches(rules({ pages: "all" }), "/order/abc", {})).toBe(false);
    expect(pageMatches(rules({ pages: "home" }), "/", {})).toBe(true);
    expect(pageMatches(rules({ pages: "home" }), "/shop", {})).toBe(false);
    expect(pageMatches(rules({ pages: "products" }), "/p/bag", {})).toBe(true);
    const id = "11111111-1111-1111-1111-111111111111";
    expect(pageMatches(rules({ pages: "selected", productIds: [id] }), "/p/bag/", { [id]: "/p/bag" })).toBe(true);
    expect(pageMatches(rules({ pages: "selected", productIds: [id] }), "/p/other", { [id]: "/p/bag" })).toBe(false);
  });
  it("respects frequency", () => {
    expect(frequencyAllows(rules({ frequency: "once" }), null, false, NOW)).toBe(true);
    expect(frequencyAllows(rules({ frequency: "once" }), NOW - 10 * DAY, false, NOW)).toBe(false);
    expect(frequencyAllows(rules({ frequency: "day" }), NOW - DAY + 1000, false, NOW)).toBe(false);
    expect(frequencyAllows(rules({ frequency: "day" }), NOW - DAY, false, NOW)).toBe(true);
    expect(frequencyAllows(rules({ frequency: "session" }), NOW - 1000, true, NOW)).toBe(false);
    expect(frequencyAllows(rules({ frequency: "session" }), NOW - 1000, false, NOW)).toBe(true);
  });
  it("picks the highest-priority pop-up that fits", () => {
    const popups = [
      { id: "a", priority: 1, rules: rules({}) },
      { id: "b", priority: 9, rules: rules({ devices: "mobile" }) },
      { id: "c", priority: 5, rules: rules({ visitors: "new" }) },
    ];
    const ctx = { path: "/", returning: false, productHrefs: {}, seen: () => ({ last: null, session: false }), now: NOW };
    expect(choosePopup(popups, { ...ctx, mobile: true })?.id).toBe("b");
    expect(choosePopup(popups, { ...ctx, mobile: false })?.id).toBe("c");
    expect(choosePopup(popups, { ...ctx, mobile: false, returning: true })?.id).toBe("a");
    expect(choosePopup(popups, { ...ctx, mobile: false, returning: true, seen: () => ({ last: NOW, session: true }) })).toBeNull();
  });
});
