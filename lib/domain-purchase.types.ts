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
  /** What the registrar charges us, in cents. Null on purchases from before we added a margin: the same as amount. */
  registrar_amount?: number | null;
  /** A renewal is another purchase of a domain that was registered here. Older rows in tests may leave it out. */
  kind?: "registration" | "renewal"; renews_from?: string | null;
  /** On a registration: when the domain expires, and the last reminder sent about it. */
  expires_at?: string | null; expiry_notice?: string | null;
  simulation_scenario: "success" | "failure" | "uncertain" | null;
  terms_version: string;
  /** The storefront it is for; purchases for one product's own page have product_id instead. */
  storefront_id?: string | null;
  /** manual: the card is held at checkout and charged once the domain is registered. */
  capture_method: "automatic" | "manual";
  payment_captured_at: string | null; submitted_at: string | null;
  /** The registrar's own words, already cleaned of contact details and keys. */
  failure_message: string | null;
  /** A charge or refund that didn't go through. Why the registration failed stays in failure_code. */
  payment_error: string | null;
  refund_kind: RefundKind | null; refund_reference: string | null; returned_at: string | null;
  failure_emailed_at: string | null;
};
/** released: the hold ended and nothing was charged. reversed: the charge disappears. refunded: a credit arrives. */
export type RefundKind = "released" | "reversed" | "refunded";

/** The registrar's price for this purchase, which an order must name exactly. */
export const registrarCost = (row: Pick<DomainPurchase, "amount" | "registrar_amount">) => row.registrar_amount ?? row.amount;

const SITE = "storefront:";
/** What a bought domain will open, written the way the Domains page and connectDomain name it. */
export const purchaseTarget = (row: Pick<DomainPurchase, "product_id" | "storefront_id">) => row.storefront_id ? SITE + row.storefront_id : row.product_id ?? "";
export const targetColumns = (target: string) => target.startsWith(SITE)
  ? { product_id: null, storefront_id: target.slice(SITE.length) }
  : { product_id: target, storefront_id: null };
