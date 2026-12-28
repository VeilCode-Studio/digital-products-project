/** Workspace search, the parts the browser and the server share: result shapes, page index, query clean-up. */

export type SearchGroup =
  | "pages" | "actions" | "products" | "storefronts" | "orders" | "discounts" | "subscribers"
  | "campaigns" | "affiliates" | "links" | "gift-cards" | "reviews" | "research";

export const GROUP_LABELS: Record<SearchGroup, string> = {
  pages: "Pages", actions: "Create", products: "Products and stores", storefronts: "Storefronts", orders: "Orders",
  discounts: "Discount codes", subscribers: "Subscribers", campaigns: "Email campaigns", affiliates: "Affiliates",
  links: "Short links", "gift-cards": "Gift cards", reviews: "Reviews", research: "Research ideas",
};
/** The order groups appear in. */
export const GROUP_ORDER = Object.keys(GROUP_LABELS) as SearchGroup[];

export type SearchHit = { id: string; group: SearchGroup; title: string; subtitle?: string; href: string; badge?: string };

export const MIN_QUERY = 2;
export const MAX_QUERY = 80;

/**
 * What a query may contain once it reaches a database filter: letters, digits and a few separators.
 * Commas, parentheses, quotes, % and _ would change the meaning of a PostgREST `or()` expression or a LIKE pattern.
 */
export function cleanQuery(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw.normalize("NFKC").replace(/[^\p{L}\p{N}@.+\-# ]/gu, " ").replace(/\s+/g, " ").trim().slice(0, MAX_QUERY);
}

export type SearchPage = { href: string; title: string; hint: string; keywords: string; group: "pages" | "actions" };

/** Things worth finding that aren't a sidebar link: a section inside a page, or a "create" shortcut. */
export const EXTRA_PAGES: readonly SearchPage[] = [
  { href: "/admin/products/new", title: "New digital product", hint: "Guides, templates and downloads", keywords: "create add upload pdf download guide template", group: "actions" },
  { href: "/admin/products/new-store", title: "New single-product store", hint: "A physical product with its own page", keywords: "create add physical dropshipping shop", group: "actions" },
  { href: "/admin/site", title: "New storefront", hint: "Another branded storefront", keywords: "create add brand site catalog", group: "actions" },
  { href: "/admin/discounts/sale/new", title: "Run a sale", hint: "One offer, code and end date everywhere", keywords: "sale promotion black friday countdown popup announcement offer", group: "actions" },
  { href: "/admin/discounts?tab=codes", title: "New discount code", hint: "Percent or fixed amount", keywords: "create add coupon promo", group: "actions" },
  { href: "/admin/campaigns", title: "New email campaign", hint: "Write to your subscribers", keywords: "create newsletter send broadcast", group: "actions" },
  { href: "/admin/email-sender", title: "Sending domain and address", hint: "Email senders", keywords: "email from address dkim spf dns sender reply postal", group: "pages" },
  { href: "/admin/connections", title: "Payments and Stripe", hint: "Connections", keywords: "stripe payout payments card checkout connect account", group: "pages" },
  { href: "/admin/connections", title: "Suppliers and CJ", hint: "Connections", keywords: "cj dropshipping supplier wallet api key", group: "pages" },
  { href: "/admin/connections", title: "Assistants and MCP", hint: "Connections", keywords: "claude chatgpt mcp assistant connector token", group: "pages" },
  { href: "/admin/orders", title: "Refunds and cancellations", hint: "Orders", keywords: "refund cancel return money back", group: "pages" },
  { href: "/admin/orders", title: "Abandoned checkouts", hint: "Orders · Recovery", keywords: "recovery abandoned cart recover", group: "pages" },
  { href: "/admin/channels", title: "TikTok and Meta pixels", hint: "Channels", keywords: "ads tracking pixel tiktok meta facebook instagram tag conversions capi", group: "pages" },
  { href: "/admin/channels", title: "Google Search Console", hint: "Channels", keywords: "verify website tag sitemap search console claim", group: "pages" },
  { href: "/admin/google-merchant", title: "Google Merchant feed", hint: "Google Merchant", keywords: "google shopping feed merchant center", group: "pages" },
  { href: "/admin/settings", title: "Store name and policies", hint: "Store settings", keywords: "name support email shipping policy refund policy markets", group: "pages" },
  { href: "/admin/domains", title: "Custom domain", hint: "Domains", keywords: "dns domain connect buy register ssl", group: "pages" },
  { href: "/admin/tax", title: "Tax registrations", hint: "Sales tax", keywords: "vat gst sales tax registration register oss nexus collect", group: "pages" },
  { href: "/admin/tax?tab=thresholds", title: "Tax thresholds", hint: "Sales tax", keywords: "nexus threshold economic register state", group: "pages" },
  { href: "/admin/tax?tab=report", title: "Tax report", hint: "Sales tax", keywords: "vat return filing collected csv accountant", group: "pages" },
  { href: "/admin/setup", title: "Go-live checklist", hint: "Setup guide", keywords: "ready publish launch checklist next steps first sale", group: "pages" },
  { href: "/admin/billing", title: "Plan, invoices and subscription", hint: "Plans & billing", keywords: "subscription trial invoice upgrade cancel plan", group: "pages" },
];

function words(text: string) { return text.toLowerCase().split(/\s+/).filter(Boolean); }

/** Higher is a better match; 0 means no match. Every word of the query must appear somewhere in the haystack. */
export function scoreText(query: string, title: string, extra = ""): number {
  const terms = words(query);
  if (!terms.length) return 0;
  const name = title.toLowerCase();
  const rest = `${name} ${extra.toLowerCase()}`;
  let score = 0;
  for (const term of terms) {
    if (!rest.includes(term)) return 0;
    if (name === term) score += 6;
    else if (name.startsWith(term)) score += 4;
    else if (name.split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(term))) score += 3;
    else if (name.includes(term)) score += 2;
    else score += 1;
  }
  return score;
}

export function rankPages<T extends { title: string; hint?: string; keywords?: string }>(items: readonly T[], query: string, limit = 6): T[] {
  return items
    .map((item) => ({ item, score: scoreText(query, item.title, `${item.hint ?? ""} ${item.keywords ?? ""}`) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.item);
}

/** Groups in display order, dropping empty ones. */
export function groupHits(hits: readonly SearchHit[]) {
  return GROUP_ORDER.map((group) => ({ group, label: GROUP_LABELS[group], hits: hits.filter((hit) => hit.group === group) })).filter((entry) => entry.hits.length);
}
