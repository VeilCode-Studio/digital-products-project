export type DomainPurchaseStatus = "checkout_pending" | "paid" | "registering" | "registration_pending" | "registered"
  | "registration_failed" | "registration_unknown" | "refund_pending" | "refunded" | "refund_failed" | "expired";

/** Private, server-only journal row. Never serialize a whole row into a client component or API response. */
export type DomainPurchase = {
  id: string; store_id: string; owner_user_id: string; product_id: string | null; hostname: string;
  origin: string; livemode: boolean; amount: number; renewal_amount: number; currency: "usd";
  years: number; auto_renew: boolean; request_hash: string; contact: Record<string, unknown> | null;
  status: DomainPurchaseStatus; stripe_session_id: string | null; stripe_payment_intent_id: string | null;
  registrar_order_id: string | null; stripe_refund_id: string | null; failure_code: string | null;
  registered_at: string | null; created_at: string; updated_at: string;
  simulation_scenario: "success" | "failure" | "uncertain" | null;
  terms_version: string;
  /** The storefront it is for; purchases for one product's own page have product_id instead. */
  storefront_id?: string | null;
};

const SITE = "storefront:";
/** What a bought domain will open, written the way the Domains page and connectDomain name it. */
export const purchaseTarget = (row: Pick<DomainPurchase, "product_id" | "storefront_id">) => row.storefront_id ? SITE + row.storefront_id : row.product_id ?? "";
export const targetColumns = (target: string) => target.startsWith(SITE)
  ? { product_id: null, storefront_id: target.slice(SITE.length) }
  : { product_id: target, storefront_id: null };
