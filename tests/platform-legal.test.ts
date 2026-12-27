import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { PLATFORM_LEGAL, type PlatformSection } from "../lib/platform-legal";
import { LEGAL_KINDS, legalDocument, type LegalKind } from "../lib/site-legal";
import { domainPath } from "../lib/domain-rules";
import { legalPath } from "../lib/storefront-paths";
import { STORE_ID } from "../lib/store-config";
import { buildDeliveryEmail } from "../lib/email";
import { PRODUCTS } from "../lib/products";
import { SUPPORT_EMAIL } from "../lib/platform-email";

const words = (section: PlatformSection): string[] => [section.heading, ...section.paragraphs, ...(section.points ?? []), ...(section.parts ?? []).flatMap(words)];
const text = (kind: LegalKind) => [PLATFORM_LEGAL[kind].title, PLATFORM_LEGAL[kind].intro, ...PLATFORM_LEGAL[kind].sections.flatMap(words)].join("\n");
const SHOP_KINDS = LEGAL_KINDS.filter((kind) => kind !== "data-deletion");

describe("PodStore's own policy pages", () => {
  it("speak for PodStore and never name a merchant or sell a download", () => {
    for (const kind of LEGAL_KINDS) {
      expect(text(kind)).toContain("PodStore");
      expect(text(kind)).not.toMatch(/Spire|digital collection|up to \d+ downloads|licence/i);
    }
    expect(PLATFORM_LEGAL.terms.title).toBe("Terms of service");
  });

  it("list every connected service", () => {
    for (const name of ["Vercel", "Supabase", "Stripe", "Resend", "Amazon Web Services", "Sentry", "Printful", "CJ Dropshipping", "Pinterest", "Meta", "TikTok", "AI assistants"]) expect(text("privacy")).toContain(name);
  });

  it("disclose what happens to Google data", () => {
    const google = words(PLATFORM_LEGAL.privacy.sections.find((section) => section.id === "google")!).join("\n");
    for (const phrase of ["Signing in with Google", "Merchant Center accounts", "website claim", "product data source", "product status", "encrypted", "disconnect", "delete",
      "https://myaccount.google.com/connections", "https://developers.google.com/terms/api-services-user-data-policy", "Limited Use"]) expect(google).toContain(phrase);
  });

  it("send subscription questions to the subscription terms instead of repeating prices", () => {
    for (const kind of ["terms", "refunds"] as const) {
      expect(text(kind)).toContain("](/subscription-terms)");
      expect(text(kind)).not.toMatch(/\$\d/);
    }
    expect(text("refunds")).toContain("that store's own refund policy applies");
  });

  it("link only to pages that exist", () => {
    for (const kind of LEGAL_KINDS) for (const [, address] of text(kind).matchAll(/\]\(([^)]+)\)/g)) {
      if (/^(https:|mailto:)/.test(address)) continue;
      const [path, hash] = address.split("#");
      expect([`app${path}/page.tsx`, `app${path.replace("/admin/", "/admin/(workspace)/")}/page.tsx`].some(existsSync), address).toBe(true);
      if (hash) expect(PLATFORM_LEGAL[path.slice(1) as LegalKind].sections.some((section) => section.id === hash)).toBe(true);
    }
  });
});

describe("the first shop's policies at /shop", () => {
  it("have a page each, away from the platform's", () => {
    for (const kind of SHOP_KINDS) {
      expect(legalPath(kind)).toBe(`/shop/${kind}`);
      expect(existsSync(`app/shop/${kind}/page.tsx`)).toBe(true);
      expect(readFileSync(`app/${kind}/page.tsx`, "utf8")).toContain("PlatformLegalPage");
    }
    expect(legalPath("terms", "11111111-1111-4111-8111-111111111111")).toBe("/shops/11111111-1111-4111-8111-111111111111/terms");
  });

  it("keep the download, licence, refund, cookie and consent terms", () => {
    const shop = SHOP_KINDS.flatMap((kind) => legalDocument(kind, SUPPORT_EMAIL, "The Shop").sections.flatMap((section) => section.paragraphs)).join("\n");
    for (const phrase of ["works for 14 days and up to 5 downloads", "personal, non-transferable licence", "You may not resell, share, sublicense", "Within 14 days of buying, we'll refund you in full",
      "usually appear within 5 to 10 business days", "limited to the amount you paid", "small cookie for 30 days", "the exact wording you agreed to and when", "Every marketing email has an unsubscribe link", "typically up to seven years"]) expect(shop).toContain(phrase);
  });

  it("are what buyers are sent to, by email and on a product's own domain", () => {
    const email = buildDeliveryEmail(PRODUCTS["lead-to-kickoff"], "token");
    const product = { id: "p", store_id: STORE_ID, kind: "digital", slug: "kit" };
    for (const kind of SHOP_KINDS) {
      expect(email.html).toContain(`/shop/${kind}"`);
      expect(email.text).toContain(`/shop/${kind}`);
      expect(domainPath(`/${kind}`, product)).toBe(`/shop/${kind}`);
      expect(domainPath(`/shop/${kind}`, product)).toBe(`/shop/${kind}`);
    }
    expect(domainPath("/shop", product)).toBeNull();
  });
});
