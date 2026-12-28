// What a link can open, as the Links and Affiliates pages show it. Safe to import from the browser.
export type LinkChoice = {
  /** "storefront:<id>", "collection:<storefront>:<id>", "product:<id>", "sale:<id>", or "home" for the main store. */
  value: string;
  label: string;
  group: "Storefronts" | "Collections" | "Products" | "Sales";
  /** The address links to it are given on, without a slash at the end. */
  base: string;
  /** Why shoppers can't open it yet, and where the link goes meanwhile. */
  off?: string;
  /** Kept only so links already using it can show it. */
  hidden?: boolean;
};
export const LINK_GROUPS = ["Storefronts", "Sales", "Collections", "Products"] as const;

export function targetValue(target: { product_id: string | null; storefront_id?: string | null; collection_id?: string | null; sale_id?: string | null }) {
  if (target.sale_id) return `sale:${target.sale_id}`;
  if (target.product_id) return `product:${target.product_id}`;
  if (target.storefront_id) return target.collection_id ? `collection:${target.storefront_id}:${target.collection_id}` : `storefront:${target.storefront_id}`;
  return "home";
}
/** An address without its https://, the way people read it. */
export const readable = (url: string) => url.replace(/^https?:\/\//, "");
