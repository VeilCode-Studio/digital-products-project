/** A creator's link (lib/follow-link.ts). */
export const AFFILIATE_LINK = /^\/via\/[^/]{1,60}$/;
/**
 * What any store's pages call from the shopper's browser, on every kind of store domain. A route missing here
 * answers 404 on stores' own domains while it works on PodStore's (tests/store-domain-routes.test.ts).
 */
export const SHOPPER_API = ["/api/popups", "/api/visit", "/api/stock-alerts", "/api/subscribe", "/api/via", "/api/csp-report", "/api/checkout", "/api/checkout/physical", "/api/cart/shipping"];
/** A brand's browser-tab and home-screen icons (lib/site-icons.ts). */
export const SITE_ICON = /^\/api\/site-icon\/(?:site|store|shop)\/[0-9a-z-]+\/[0-9a-z]+\/\d+(?:\.png)?$/i;
/**
 * Where a word typed after a store's own domain goes: the short-link route, which opens the link or, when there
 * is none, the store's home page. Files (dots) and deeper paths stay "not found". Null for anything else.
 */
export function domainWord(path: string): string | null {
  return /^\/[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(path) && path.length <= 33 ? `/go${path}` : null;
}

/** Explicit paths on a whole-store domain. Management, other tenants and unrelated APIs stay private. */
export function siteDomainPath(path: string, storeId: string): string | null {
  const base = `/shops/${storeId}`;
  if (path === "/") return base;
  if (path === base || path.startsWith(`${base}/`)) return path;
  if (
    path === "/shop" ||
    path === "/gift-card" ||
    path === "/order" ||
    /^\/(collections|pages)\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path) ||
    /^\/(p|s)\/[a-z0-9]+(?:-[a-z0-9]+)*(?:\/(?:thank-you|cancel|policies\/(?:privacy|terms|shipping|returns|contact)))?$/.test(
      path,
    ) ||
    ["/privacy", "/terms", "/refunds", "/support", "/data-deletion"].includes(
      path,
    )
  )
    return base + path;
  if (
    [
      ...SHOPPER_API,
      "/api/cart/checkout",
      "/api/cart/offer",
      "/api/cart/code",
      "/api/cart/restore",
      "/api/cart/follow-up",
      "/api/cart/status",
      "/api/newsletter",
      "/newsletter/confirm",
      "/api/newsletter/confirm",
      "/api/gift-cards/checkout",
      "/api/cart/download",
      "/api/site-media",
      "/api/orders/cancel",
    ].includes(path) ||
    /^\/api\/products\/[a-zA-Z0-9-]+\/cover(?:\/\d+(?:\/showcase\/\d+)?)?$/.test(path) ||
    SITE_ICON.test(path) ||
    AFFILIATE_LINK.test(path)
  )
    return path;
  return null;
}
