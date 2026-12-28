import type { StoreSite } from "./store-site";

// Whether shoppers can really open a product. A published product in a storefront that isn't published, or
// that hasn't been published again since the product joined it, still answers "not found", so "live" is only
// said when all three agree. Safe to import from the browser. The rule for shoppers is productChannelAvailable
// (lib/catalog.ts); this one also says why not.

export type ShopState =
  /** The product itself is a draft. */
  | "draft"
  /** Shoppers can open it. */
  | "live"
  /** Published, but its storefront isn't. */
  | "storefront_off"
  /** Published, but its storefront went live before it was added, so it needs publishing again. */
  | "storefront_update"
  /** Its storefront doesn't list it: it was unticked under Products. */
  | "not_listed"
  /** Its storefront sells one product only, and it's another one. */
  | "not_hero";

type Site = Pick<StoreSite, "productIds" | "mode" | "heroProductId">;

export function shopState(
  product: { id: string; status: string; storefront_id?: string | null },
  storefront: { site_draft: Site | null; site_published: Site | null } | null | undefined,
): ShopState {
  if (product.status !== "published") return "draft";
  if (!product.storefront_id) return "live";
  const live = storefront?.site_published, draft = storefront?.site_draft ?? live;
  const hidden = (site: Site) => site.mode === "spotlight" && site.heroProductId !== product.id;
  if (live?.productIds?.includes(product.id) && !hidden(live)) return "live";
  if (!draft?.productIds?.includes(product.id)) return "not_listed";
  if (hidden(draft)) return "not_hero";
  return live ? "storefront_update" : "storefront_off";
}
