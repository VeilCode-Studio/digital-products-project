import type { StoreSite } from "./store-site";
export type StorefrontRecord = {
  id: string;
  store_id: string;
  is_primary: boolean;
  site_draft: StoreSite | null;
  site_published: StoreSite | null;
  revision: number;
  published_at: string | null;
  deleted_at: string | null;
  created_at: string;
  /** Ad pixels for the whole storefront (lib/storefront-pixels.ts). */
  tiktok_pixel_id?: string | null;
  meta_pixel_id?: string | null;
  /** Seller, returns, processing time and delivery rule, entered once (lib/store-details.ts). */
  selling_details?: Record<string, unknown>;
};
export type StorefrontPreviewLink = {
  id: string;
  store_id: string;
  storefront_id: string;
  token_hash: string;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
};
