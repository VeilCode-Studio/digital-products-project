/** A creator's link (lib/follow-link.ts). */
export const AFFILIATE_LINK = /^\/via\/[^/]{1,60}$/;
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
      "/api/cart/checkout",
      "/api/cart/shipping",
      "/api/cart/offer",
      "/api/cart/code",
      "/api/cart/restore",
      "/api/cart/status",
      "/api/newsletter",
      "/newsletter/confirm",
      "/api/newsletter/confirm",
      "/api/csp-report",
      "/api/via",
      "/api/gift-cards/checkout",
      "/api/cart/download",
      "/api/site-media",
      "/api/checkout",
      "/api/checkout/physical",
      "/api/subscribe",
      "/api/orders/cancel",
    ].includes(path) ||
    /^\/api\/products\/[a-zA-Z0-9-]+\/cover(?:\/\d+)?$/.test(path) ||
    AFFILIATE_LINK.test(path)
  )
    return path;
  return null;
}
