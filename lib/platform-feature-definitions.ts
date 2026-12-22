export const PLATFORM_FEATURES = {
  storefronts: {
    title: "Storefronts",
    description:
      "Branded Spotlight and Catalog sites, their studios, collections and previews.",
    stops:
      "Takes branded storefronts and preview links offline. Blocks catalog editing, uploads, assistant storefront tools and new catalog checkouts.",
    keeps:
      "Standalone products, saved designs and paid-order delivery remain available.",
    icon: "store",
  },
  assistants: {
    title: "AI assistants",
    description:
      "ChatGPT, Claude, Gemini and command-line connections to the platform.",
    stops:
      "Pauses existing assistant connections and blocks new grants, tokens, tool calls and embedded previews.",
    keeps:
      "Connections are retained and can still be revoked. Existing tokens keep their original expiry dates.",
    icon: "sparkles",
  },
  research: {
    title: "Product research",
    description:
      "The research board, supplier discovery, ad searches and assistant research tools.",
    stops:
      "Blocks research reads and changes, supplier/ad discovery and product creation from research.",
    keeps:
      "Saved research and existing products are retained. Order fulfilment and supplier tracking continue.",
    icon: "radar",
  },
  domain_shopping: {
    title: "Domain shopping",
    description:
      "Domain availability, price quotes and new domain purchase checkouts.",
    stops: "Stops new searches, purchase previews and domain payment sessions.",
    keeps:
      "Existing domain connections and already-paid registration, refund and recovery work continue.",
    icon: "globe",
  },
} as const;
export type PlatformFeatureKey = keyof typeof PLATFORM_FEATURES;
export type FeatureEnvironment = "production" | "preview" | "development";
export type PlatformFeatureRow = {
  environment: FeatureEnvironment;
  key: PlatformFeatureKey;
  enabled: boolean;
  revision: number;
  updated_at: string;
  updated_by: string | null;
};
export type PlatformFeatureAudit = {
  id: string;
  environment: FeatureEnvironment;
  key: PlatformFeatureKey;
  enabled: boolean;
  previous_enabled: boolean;
  revision: number;
  actor_id: string;
  reason: string;
  created_at: string;
};
export type PlatformFeatureFlags = Record<PlatformFeatureKey, boolean>;
export const FEATURE_CACHE_MS = 5000;
export const featureKey = (value: unknown): value is PlatformFeatureKey =>
  typeof value === "string" && Object.hasOwn(PLATFORM_FEATURES, value);
export const FEATURE_NAV: Partial<Record<string, PlatformFeatureKey>> = {
  "/admin/site": "storefronts",
  "/admin/research": "research",
};

/** A disabled module is rejected before its route imports or data work start. */
export function featureForPath(path: string): PlatformFeatureKey | null {
  if (/^\/sites\/[0-9a-f-]{36}\/order$/.test(path)) return null; // Paid receipts must remain reachable.
  if (/^\/shops\/[0-9a-f-]{36}\/(?:shop|gift-card|collections|pages)(?:\/|$)/.test(path))
    return "storefronts";
  if (
    /^\/admin\/site(?:\/|$)|^\/api\/admin\/site(?:\/|$)|^\/api\/site-media$|^\/sites(?:\/|$)|^\/preview\/storefront(?:\/|$)|^\/api\/cart\/checkout$|^\/api\/gift-cards\/checkout$/.test(
      path,
    )
  )
    return "storefronts";
  if (/^\/admin\/research(?:\/|$)|^\/api\/admin\/research(?:\/|$)/.test(path))
    return "research";
  if (
    /^\/api\/mcp(?:\/|$)|^\/oauth\/authorize(?:\/|$)|^\/api\/oauth\/(?:authorize|register|token)(?:\/|$)/.test(
      path,
    )
  )
    return "assistants";
  return null;
}
export function featureForTool(name: string): PlatformFeatureKey | null {
  if (/storefront/.test(name)) return "storefronts";
  if (
    /research/.test(name) ||
    ["search_meta_ads", "search_cj_products", "get_cj_product_costs", "search_pinterest_trends", "list_printful_catalog", "get_printful_catalog_product"].includes(
      name,
    )
  )
    return "research";
  return null;
}
