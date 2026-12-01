import { describe, expect, it } from "vitest";
import { SITE_TEMPLATES, applyTemplate, siteQuality, findTemplate } from "@/lib/site-templates";
import { parseSiteLook, parseStoreSite, starterSite } from "@/lib/store-site";
import { contrastRatio, onAccent } from "@/lib/color-contrast";

describe("storefront templates", () => {
  it.each(SITE_TEMPLATES.map((t) => [t.id, t] as const))("%s passes the look rules", (_, t) => {
    expect(parseSiteLook(t.look)).toEqual(t.look.footer === null ? { ...t.look, footer: undefined } : t.look);
    expect(contrastRatio(t.look.accent, onAccent(t.look.accent))).toBeGreaterThanOrEqual(4.5);
    if (t.look.footer) expect(contrastRatio(t.look.footer, onAccent(t.look.footer))).toBeGreaterThanOrEqual(4.5);
  });

  it("applies a template without losing the owner's work", () => {
    const site = { ...starterSite("Avelune", "catalog", "Gentle skincare for sensitive skin."), productIds: ["p1"],
      pages: [{ id: "mine", slug: "about-us", title: "About us", body: "My words" }] };
    const next = parseStoreSite(applyTemplate(site, findTemplate("bloom")!));
    expect(next.template).toBe("bloom");
    expect(next.productIds).toEqual(["p1"]);
    expect(next.pages.find((p) => p.slug === "about-us")!.body).toBe("My words");
    expect(next.pages.map((p) => p.slug)).toContain("faq");
    expect(next.sections[0]).toMatchObject({ type: "hero", text: "Gentle skincare for sensitive skin." });
    expect(next.sections.find((s) => s.type === "story")!.title).toBe("behind Avelune");
    expect(next.navigation.some((n) => n.target === "page:bloom-faq")).toBe(true);
  });

  it("every template result is a valid store", () => {
    for (const t of SITE_TEMPLATES) expect(() => parseStoreSite(applyTemplate(starterSite("Shop", "spotlight"), t))).not.toThrow();
  });

  it("keeps older looks without the new options valid", () => {
    const { header, hero, footer, headingCase, ...old } = SITE_TEMPLATES[0].look;
    void header; void hero; void footer; void headingCase;
    expect(parseSiteLook(old)).toEqual(old);
    expect(() => parseSiteLook({ ...old, hero: "giant" })).toThrow();
  });

  it("flags starter text and missing pieces", () => {
    const site = applyTemplate(starterSite("Shop", "catalog"), SITE_TEMPLATES[0]);
    const checks = siteQuality(site, []);
    expect(checks.find((c) => c.id === "design")!.done).toBe(true);
    expect(checks.find((c) => c.id === "about")!.done).toBe(false);
    expect(checks.find((c) => c.id === "logo")!.done).toBe(false);
  });
});
