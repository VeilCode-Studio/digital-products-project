// A storefront's help and legal pages (/support, /privacy, /terms, /refunds, /data-deletion), written for what it
// sells. Digital-only storefronts keep the download wording (lib/site-legal.ts). Once a storefront sells physical
// goods, the pages are built from those products' own policy settings and shipping rates (lib/store-policies.ts),
// so shoppers only ever see one set of policies.

import { LEGAL_TITLES, LEGAL_UPDATED, legalDocument, type LegalDocument, type LegalKind, type LegalSection } from "./site-legal";
import { privacyUpdated, STORE_COOKIES, VISIT_SECTION } from "./visit-privacy";
import { buildPolicy, type PolicyContext, type PolicyKind, type StorePolicies } from "./store-policies";

export type PhysicalTerms = { name: string; currency: string; rates: PolicyContext["rates"]; policies: StorePolicies;
  /** Set when the product has its own delivery rule; otherwise the storefront's answer applies. */
  quotedUs?: boolean;
};
export type StorefrontGoods = { digital: boolean; physical: boolean; terms: PhysicalTerms[] } & Pick<PolicyContext, "abroad" | "quotedUs">;
export type StorefrontLegal = LegalDocument & { updatedAt: string };

export const SHIPPING_TITLE = "Shipping & returns";
/** The page names a storefront uses in its help navigation. */
export function storefrontLegalTitles(goods: StorefrontGoods): Record<LegalKind, string> {
  return goods.physical ? { ...LEGAL_TITLES, refunds: SHIPPING_TITLE } : LEGAL_TITLES;
}

/** Products whose settings and rates read the same, largest group first. */
function groupTerms(terms: PhysicalTerms[]) {
  const groups = new Map<string, PhysicalTerms[]>();
  for (const item of terms) {
    const settings = { ...item.policies, updatedAt: "" };
    const key = JSON.stringify([item.currency, settings, item.rates, ...(item.quotedUs === undefined ? [] : [item.quotedUs])]);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.values()].sort((a, b) => b.length - a.length);
}

export function storefrontLegalDocument(kind: LegalKind, input: {
  store: string; support: string; goods: StorefrontGoods; adPlatforms?: string[];
}): StorefrontLegal {
  const { store, support, goods, adPlatforms = [] } = input;
  const digital = legalDocument(kind, support, store);
  if (!goods.physical) return { ...digital, updatedAt: LEGAL_UPDATED };

  const title = storefrontLegalTitles(goods)[kind];
  const digitalSections = (...headings: string[]) => goods.digital
    ? digital.sections.filter((section) => headings.includes(section.heading)) : [];
  const groups = groupTerms(goods.terms);
  const updatedAt = goods.terms.map((item) => item.policies.updatedAt).sort().at(-1) ?? LEGAL_UPDATED;
  const build = (policy: PolicyKind, group: PhysicalTerms[]) => buildPolicy(policy, {
    brand: store, productName: group[0].name, supportEmail: support, currency: group[0].currency,
    rates: group[0].rates, policies: group[0].policies, adPlatforms, abroad: goods.abroad, quotedUs: group[0].quotedUs ?? goods.quotedUs,
  });
  /** One policy across every group; when products differ, each heading says which products it covers. */
  const combined = (policy: PolicyKind) => groups.flatMap((group) => build(policy, group).sections.map((section) => groups.length > 1
    ? { ...section, heading: `${section.heading}: ${group.map((item) => item.name).join(", ")}` } : section));

  const main = groups[0];
  const ask = `Email ${support} and we'll reply ${main?.[0].policies.responseTime ?? "as soon as we can"}.`;
  // No finished policy settings yet (a draft storefront), or they couldn't be read: say so, never download wording.
  const pending: LegalSection[] = [{ heading: "Details", paragraphs: [`Ask us about ${title.toLowerCase()} before you order. ${ask}`] }];
  const page = (intro: string, sections: LegalSection[]): StorefrontLegal => ({ title, intro, sections, updatedAt: kind === "privacy" ? privacyUpdated(updatedAt) : updatedAt });

  switch (kind) {
    case "refunds":
      return page(`How ${store} ships orders, and what to do if something isn't right.`, main
        ? [...combined("shipping"), ...combined("returns"), ...digitalSections("When we refund", "When we usually don't").map((section) => ({ ...section, heading: `Digital downloads: ${section.heading.toLowerCase()}` }))]
        : pending);
    case "terms":
      return page(main ? build("terms", main).intro : `These terms apply when you buy from ${store}.`, main
        ? [...build("terms", main).sections, ...digitalSections("What you're buying", "Your licence")]
        : pending);
    case "privacy":
      return page(main ? build("privacy", main).intro : `This policy explains how ${store} uses your personal information.`, main
        ? [...build("privacy", main).sections,
          ...(goods.digital ? [{ heading: "Digital downloads", paragraphs: ["For a digital product we also use your email address to send your download link. If you ask for a free download we keep your address to send it, and we only send you news if you ticked the box for it."] }] : [])]
        : [...pending, VISIT_SECTION, { heading: "Cookies", paragraphs: STORE_COOKIES }]);
    case "support":
      return page(`Need help with an order or a product? ${ask}`, [
        { heading: "About your order", paragraphs: ["Write from the address you used at checkout if you can, and include your order reference from the confirmation email."] },
        { heading: "Shipping and returns", paragraphs: [`You get a tracking link by email as soon as your order ships. The ${SHIPPING_TITLE} page has delivery times, returns and what we do about damaged or lost parcels.`] },
        ...digitalSections("Digital products"),
        ...(main ? build("contact", main).sections.filter((section) => section.heading === "Who we are") : []),
        { heading: "Your data", paragraphs: ["To see, correct or delete the personal information we hold about you, email us. The privacy policy and data deletion page explain what we keep and why."] },
      ]);
    case "data-deletion":
      return page(digital.intro, [
        { heading: "How to ask", paragraphs: [`Email ${support} with the subject “Delete my data”, from the email address you used to order or contact us. We may ask you to confirm the request from that address so no one else can delete your information.`] },
        { heading: "What we delete", paragraphs: [
          `We delete your contact and delivery details and your messages to us${goods.digital ? ", and end any active download links" : ""}. We confirm by email once it's done, usually within 30 days.`,
          "We keep order records where delivery, returns, tax or accounting obligations require it, and only for as long as they do. Stripe keeps its own payment records under its privacy policy.",
        ] },
        ...(adPlatforms.length ? [{ heading: "Advertising", paragraphs: [`This store uses advertising tools from ${adPlatforms.join(" and ")}. The privacy policy explains what they receive and how to opt out.`] }] : []),
      ]);
  }
}
