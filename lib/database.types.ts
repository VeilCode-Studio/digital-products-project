import type {
  CatalogProduct,
  Checkout,
  Store,
  DeliveryProduct,
  PhysicalSnapshot,
  ProductVariant,
  ShippingAddress,
  ShippingRate,
  ShippingProfile,
} from "./catalog.types";
import type {
  PaymentConnection,
  PaymentOAuthAttempt,
  ProductPaymentRef,
} from "./payment.types";
import type { RateInput, VariantInput } from "./store-input";
import type { ResearchProduct } from "./research.types";
import type { StoreDomain } from "./domain-types";
import type { DomainPurchase } from "./domain-purchase.types";
// Mirrors the migrations. Keep these types with the schema.
/** A change an assistant suggested to a live product, waiting for the merchant (lib/change-suggestions.ts). */
export type ProductChangeSuggestion = {
  id: string; store_id: string; product_id: string; connection_id: string | null; revision: number;
  document: unknown; costs: unknown; note: string; status: "pending" | "approved" | "declined" | "replaced";
  created_at: string; decided_at: string | null;
  /** The assistant that decided, by name; null when the merchant did it in the admin. */
  decided_by: string | null;
};
export type McpScope = "read" | "research" | "build" | "manage";
export type McpClient = {
  client_id: string;
  name: string;
  redirect_uris: string[];
  secret_hash: string | null;
  jwks_uri: string | null;
  created_at: string;
};
export type McpConnection = {
  id: string;
  store_id: string;
  kind: "oauth" | "token";
  name: string;
  client_id: string | null;
  scopes: McpScope[];
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};
export type McpSecret = {
  hash: string;
  kind: "code" | "access" | "refresh" | "personal";
  connection_id: string;
  details: Record<string, unknown>;
  expires_at: string | null;
  used_at: string | null;
  created_at: string;
};
export type McpActivity = {
  id: number;
  connection_id: string;
  tool: string;
  summary: string;
  ok: boolean;
  created_at: string;
};
export type McpUpload = {
  id: string;
  connection_id: string;
  product_id: string | null;
  filename: string;
  size: number;
  parts: string[];
  received: number;
  created_at: string;
};
import type { DiscountCode } from "./discount-codes";
import type { Subscriber } from "./subscribers";
import type { Review as ReviewRow } from "./reviews";

// supabase/migrations/20261202090000_growth_round_two.sql
export type EmailCampaign = {
  id: string;
  store_id: string;
  subject: string;
  body: string;
  button_label: string | null;
  button_url: string | null;
  /** Products showcased in the email, in order (up to 3). */
  product_ids: string[];
  /** A buyer's published review shown in it (lib/review-refs.ts). */
  review?: import("./review-refs").ReviewRef | null;
  /** Which lists it goes to (lib/audience-lists.ts); null is everyone. */
  audience?: import("./audience-lists").Audience | null;
  /** The sale this email announces (lib/sales.ts). */
  sale_id?: string | null;
  /** What it told people about that sale when it was sent. */
  sale_facts?: { offer: string; endsAt: string; scope: string } | null;
  status: "draft" | "sending" | "sent";
  recipients: number;
  sent_count: number;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
};
export type EmailCampaignSend = { campaign_id: string; subscriber_id: string; sent_at: string };
export type Affiliate = {
  id: string;
  store_id: string;
  code: string;
  name: string;
  email: string | null;
  commission_percent: number;
  product_id: string | null;
  storefront_id: string | null;
  /** The collection inside that storefront (supabase/migrations/20270104090000_affiliate_collections.sql). */
  collection_id: string | null;
  active: boolean;
  clicks: number;
  last_clicked_at: string | null;
  paid_out: number;
  created_at: string;
  updated_at: string;
};

// supabase/migrations/20261119000000_short_links.sql
export type ShortLink = {
  id: string;
  store_id: string;
  slug: string;
  product_id: string | null;
  /** With no product: the storefront it opens, or one of its collections. All three empty means the main store. */
  storefront_id: string | null;
  collection_id: string | null;
  /** The sale it opens while that runs (lib/sales.ts); its storefront the rest of the time. */
  sale_id?: string | null;
  /** False when another merchant has the word on PodStore's address, so it works on this store's domain only. */
  on_platform: boolean;
  source: "tiktok" | "instagram" | "youtube" | "facebook" | "other";
  label: string | null;
  active: boolean;
  clicks: number;
  last_clicked_at: string | null;
  created_at: string;
  updated_at: string;
};
/** One day of visits to one store from one source: the whole visit (product_id "") or one product. */
export type VisitDay = { store_id: string; place: string; day: string; source: string; product_id: string; visits: number; viewed: number; added: number; checkouts: number; paid: number };
export type ShortLinkClick = {
  id: number;
  link_id: string;
  created_at: string;
  country: string | null;
  device: "mobile" | "tablet" | "desktop" | null;
  in_app: "tiktok" | "instagram" | "facebook" | null;
};
export type IntegrationToken = {
  provider: "cj";
  access_token: string;
  expires_at: string;
  updated_at: string;
};
export type Order = {
  cart_snapshot?: import("./cart-types").CartSnapshot | null;
  id: string;
  stripe_session_id: string;
  product_id: string;
  email: string;
  amount_total: number | null;
  /** Sales tax or VAT Stripe Tax charged (lib/tax.ts); absent when there was none. */
  tax_amount?: number | null;
  /** The discount code used at checkout, and how much it saved (lib/discount-codes.ts). */
  discount_code?: string | null;
  discount_amount?: number | null;
  /** The single review request (lib/reviews.ts): when it was sent, and its link's hash. */
  review_requested_at?: string | null;
  review_token_hash?: string | null;
  /** What the owner paid the supplier for this order (lib/margins.ts). */
  supplier_cost?: number | null;
  currency: string | null;
  /** Null for physical orders, which have no download. */
  download_token_hash: string | null;
  download_count: number;
  max_downloads: number;
  token_expires_at: string | null;
  email_status: "pending" | "sent";
  email_sent_at: string | null;
  created_at: string;
  delivery_lock_id: string | null;
  delivery_locked_until: string | null;
  store_id: string;
  product_snapshot: DeliveryProduct | null;
  payment_connection_id?: string | null;
  // Physical orders (supabase/migrations/20261112140000_physical_products.sql).
  kind?: "digital" | "physical";
  customer_name?: string | null;
  shipping_address?: ShippingAddress | null;
  physical_snapshot?: PhysicalSnapshot | null;
  fulfillment_status?: FulfillmentStatus | null;
  supplier_order_ref?: string | null;
  tracking_number?: string | null;
  tracking_carrier?: string | null;
  tracking_url?: string | null;
  ordered_at?: string | null;
  shipped_at?: string | null;
  delivered_at?: string | null;
  tracking_email_sent_at?: string | null;
  // Delays and cancellations (supabase/migrations/20261113120000_order_delays.sql).
  delay_notices?: DelayNotice[];
  cancel_token_hash?: string | null;
  cancelled_at?: string | null;
  cancelled_by?: "owner" | "customer" | null;
  refund_id?: string | null;
  refunded_amount?: number | null;
  // Printful print-on-demand (lib/printful.ts).
  printful_order_id?: number | null;
  printful_status?: string | null;
  printful_error?: string | null;
  printful_attempts?: number;
  printful_alerted_at?: string | null;
};
export type DelayNotice = { sentAt: string; shipBy: string; reason: string };
export type FulfillmentStatus =
  | "needs_ordering"
  | "ordered"
  | "shipped"
  | "delivered"
  | "cancelled";

export type StripeOnboardingAccount = {
  id: string;
  store_id: string;
  owner_user_id: string;
  livemode: boolean;
  country: string;
  display_name: string;
  contact_email: string;
  account_id: string | null;
  created_at: string;
};
export type CartDownload = {
  id: string;
  order_id: string;
  store_id: string;
  product_id: string;
  product_snapshot: DeliveryProduct;
  token_hash: string;
  expires_at: string;
  download_count: number;
};
export type Database = {
  public: {
    Tables: {
      platform_customer_audit: { Row: {id:number;customer_id:string;action:string;detail:string;actor:string;created_at:string}; Insert: {customer_id:string;action:string;actor:string;detail?:string}; Update: never; Relationships: [] };
      signup_events: { Row: {id:number;event:string;visitor:string|null;user_id:string|null;method:string|null;created_at:string}; Insert: {event:string;visitor?:string|null;user_id?:string|null;method?:string|null}; Update: never; Relationships: [] };
      billing_config: { Row: import('./billing-plans').BillingConfig; Insert: import('./billing-plans').BillingConfig; Update: Partial<import('./billing-plans').BillingConfig>; Relationships: [] };
      workspace_billing: { Row: import('./billing-plans').WorkspaceBilling; Insert: Partial<import('./billing-plans').WorkspaceBilling> & {store_id:string;livemode:boolean}; Update: Partial<import('./billing-plans').WorkspaceBilling>; Relationships: [] };
      billing_checkouts: { Row: import('./billing-plans').BillingAttempt; Insert: import('./billing-plans').BillingAttempt; Update: Partial<import('./billing-plans').BillingAttempt>; Relationships: [] };
      billing_founders: { Row: {store_id:string;livemode:boolean;reserved_until:string;paid_at:string|null}; Insert: {store_id:string;livemode:boolean;reserved_until:string;paid_at?:string|null}; Update: {reserved_until?:string;paid_at?:string}; Relationships: [] };
      billing_expiry_notices: { Row: {store_id:string;livemode:boolean;kind:string;period_end:string;sent_at:string}; Insert: {store_id:string;livemode:boolean;kind:string;period_end:string}; Update: never; Relationships: [] };
      integration_alerts: { Row: import("./integration-health").IntegrationAlert & {updated_at:string}; Insert: Partial<import("./integration-health").IntegrationAlert> & {provider:string;status:"ok"|"failing";updated_at?:string}; Update: Partial<import("./integration-health").IntegrationAlert> & {updated_at?:string}; Relationships: [] };
      search_console_sites: { Row: import("./search-console").SearchConsoleSite; Insert: Partial<import("./search-console").SearchConsoleSite> & Pick<import("./search-console").SearchConsoleSite, "store_id" | "place">; Update: Partial<import("./search-console").SearchConsoleSite>; Relationships: [] };
      checklist_ticks: { Row: {store_id:string;scope:string;item:string;state:"done"|"skipped";ticked_by:string|null;ticked_at:string}; Insert: {store_id:string;scope:string;item:string;state:"done"|"skipped";ticked_by?:string|null;ticked_at?:string}; Update: {state?:"done"|"skipped"}; Relationships: [] };
      cj_connections: { Row: import("./cj-connections").CjConnectionRow; Insert: Partial<import("./cj-connections").CjConnectionRow> & Pick<import("./cj-connections").CjConnectionRow, "store_id" | "api_key">; Update: Partial<import("./cj-connections").CjConnectionRow>; Relationships: [] };
      printful_connections: { Row: import("./printful").PrintfulConnection; Insert: Partial<import("./printful").PrintfulConnection> & Pick<import("./printful").PrintfulConnection, "store_id" | "printful_store_id" | "access_token" | "refresh_token" | "expires_at">; Update: Partial<import("./printful").PrintfulConnection>; Relationships: [] };
      printful_products: { Row: import("./printful").PrintfulDesign; Insert: Omit<import("./printful").PrintfulDesign, "created_at"> & { created_at?: string }; Update: Partial<import("./printful").PrintfulDesign>; Relationships: [] };
      printful_mockup_jobs: {
        Row: import("./mcp/printful-jobs").MockupJob;
        Insert: Pick<import("./mcp/printful-jobs").MockupJob, "store_id" | "input">;
        Update: Partial<import("./mcp/printful-jobs").MockupJob>;
        Relationships: [];
      };
      google_merchant_connections: { Row: import("./google-merchant").GoogleMerchantConnection; Insert: Partial<import("./google-merchant").GoogleMerchantConnection> & Pick<import("./google-merchant").GoogleMerchantConnection, "store_id" | "access_token" | "refresh_token" | "access_expires_at">; Update: Partial<import("./google-merchant").GoogleMerchantConnection>; Relationships: [] };
      google_merchant_storefronts: { Row: import("./google-merchant").GoogleMerchantStorefrontRow; Insert: Partial<import("./google-merchant").GoogleMerchantStorefrontRow> & Pick<import("./google-merchant").GoogleMerchantStorefrontRow, "storefront_id" | "store_id">; Update: Partial<import("./google-merchant").GoogleMerchantStorefrontRow>; Relationships: [] };
      pinterest_connections: { Row: import("./pinterest").PinterestConnection; Insert: Partial<import("./pinterest").PinterestConnection> & Pick<import("./pinterest").PinterestConnection, "store_id" | "pinterest_user_id" | "access_token" | "refresh_token" | "access_expires_at">; Update: Partial<import("./pinterest").PinterestConnection>; Relationships: [] };
      pinterest_storefronts: { Row: import("./pinterest").PinterestStorefrontRow; Insert: Partial<import("./pinterest").PinterestStorefrontRow> & Pick<import("./pinterest").PinterestStorefrontRow, "storefront_id" | "store_id">; Update: Partial<import("./pinterest").PinterestStorefrontRow>; Relationships: [] };
      pinterest_pins: { Row: import("./pinterest").PinterestPinRow; Insert: Partial<import("./pinterest").PinterestPinRow> & Pick<import("./pinterest").PinterestPinRow, "store_id" | "image_url" | "link" | "content_key">; Update: Partial<import("./pinterest").PinterestPinRow>; Relationships: [] };
      pinterest_events: { Row: import("./pinterest").PinterestEventRow; Insert: Partial<Omit<import("./pinterest").PinterestEventRow, "id">> & Pick<import("./pinterest").PinterestEventRow, "store_id" | "storefront_id" | "event_name" | "event_id">; Update: Partial<import("./pinterest").PinterestEventRow>; Relationships: [] };
      sales: { Row: import("./sales-shared").Sale; Insert: Partial<import("./sales-shared").Sale> & Pick<import("./sales-shared").Sale, "store_id" | "storefront_id" | "name" | "code" | "starts_at" | "ends_at">; Update: Partial<import("./sales-shared").Sale>; Relationships: [] };
      popup_campaigns: { Row: import("./popups-shared").PopupCampaign; Insert: Partial<import("./popups-shared").PopupCampaign> & {store_id:string;name:string}; Update: Partial<import("./popups-shared").PopupCampaign>; Relationships: [] };
      platform_settings: { Row: {environment:string;key:string;value:unknown;updated_at:string;updated_by:string|null}; Insert: {environment:string;key:string;value:unknown;updated_at?:string;updated_by?:string|null}; Update: {value?:unknown;updated_at?:string;updated_by?:string|null}; Relationships: [] };
      billing_partners: { Row: {email:string;note:string;created_at:string}; Insert: {email:string;note?:string}; Update: {note?:string}; Relationships: [] };
      billing_events: { Row: {event_id:string;livemode:boolean;store_id:string;kind:string;object_id:string;created_at:string}; Insert: {event_id:string;livemode:boolean;store_id:string;kind:string;object_id:string}; Update: never; Relationships: [] };
      platform_features: {
        Row: import("./platform-feature-definitions").PlatformFeatureRow;
        Insert: import("./platform-feature-definitions").PlatformFeatureRow;
        Update: Partial<
          import("./platform-feature-definitions").PlatformFeatureRow
        >;
        Relationships: [];
      };
      platform_feature_audit: {
        Row: import("./platform-feature-definitions").PlatformFeatureAudit;
        Insert: import("./platform-feature-definitions").PlatformFeatureAudit;
        Update: never;
        Relationships: [];
      };
      storefronts: {
        Row: import("./storefront-record.types").StorefrontRecord;
        Insert: Partial<import("./storefront-record.types").StorefrontRecord> &
          Pick<
            import("./storefront-record.types").StorefrontRecord,
            "id" | "store_id"
          >;
        Update: Partial<import("./storefront-record.types").StorefrontRecord>;
        Relationships: [];
      };
      storefront_preview_links: {
        Row: import("./storefront-record.types").StorefrontPreviewLink;
        Insert: Pick<
          import("./storefront-record.types").StorefrontPreviewLink,
          "store_id" | "storefront_id" | "token_hash" | "expires_at"
        > &
          Partial<import("./storefront-record.types").StorefrontPreviewLink>;
        Update: Partial<
          import("./storefront-record.types").StorefrontPreviewLink
        >;
        Relationships: [];
      };
      domain_purchases: {
        Row: DomainPurchase;
        Insert: Pick<
          DomainPurchase,
          | "id"
          | "store_id"
          | "owner_user_id"
          | "product_id"
          | "hostname"
          | "origin"
          | "livemode"
          | "amount"
          | "renewal_amount"
          | "years"
          | "request_hash"
          | "contact"
        > &
          Partial<DomainPurchase>;
        Update: Partial<DomainPurchase>;
        Relationships: [];
      };
      store_domains: {
        Row: StoreDomain;
        Insert: Pick<
          StoreDomain,
          "id" | "store_id" | "product_id" | "hostname"
        > &
          Partial<StoreDomain>;
        Update: Partial<StoreDomain>;
        Relationships: [];
      };
      cart_downloads: {
        Row: CartDownload;
        Insert: Omit<CartDownload, "id" | "download_count"> &
          Partial<CartDownload>;
        Update: Partial<CartDownload>;
        Relationships: [];
      };
      stripe_onboarding_accounts: {
        Row: StripeOnboardingAccount;
        Insert: Partial<StripeOnboardingAccount> &
          Pick<
            StripeOnboardingAccount,
            | "store_id"
            | "owner_user_id"
            | "livemode"
            | "country"
            | "display_name"
            | "contact_email"
          >;
        Update: Partial<StripeOnboardingAccount>;
        Relationships: [];
      };
      payment_connections: {
        Row: PaymentConnection;
        Insert: Partial<PaymentConnection> &
          Pick<
            PaymentConnection,
            | "store_id"
            | "provider"
            | "external_account_id"
            | "livemode"
            | "status"
          >;
        Update: Partial<PaymentConnection>;
        Relationships: [];
      };
      payment_oauth_attempts: {
        Row: PaymentOAuthAttempt;
        Insert: PaymentOAuthAttempt;
        Update: Partial<PaymentOAuthAttempt>;
        Relationships: [];
      };
      product_payment_refs: {
        Row: ProductPaymentRef;
        Insert: ProductPaymentRef;
        Update: Partial<ProductPaymentRef>;
        Relationships: [];
      };
      research_products: {
        Row: ResearchProduct & { store_id: string };
        Insert: Pick<ResearchProduct, "title"> &
          Partial<ResearchProduct> & { store_id: string };
        Update: Partial<ResearchProduct>;
        Relationships: [];
      };
      mcp_clients: {
        Row: McpClient;
        Insert: Omit<McpClient, "created_at" | "secret_hash" | "jwks_uri"> & {
          secret_hash?: string | null;
          jwks_uri?: string | null;
        };
        Update: Partial<McpClient>;
        Relationships: [];
      };
      mcp_connections: {
        Row: McpConnection;
        Insert: Pick<McpConnection, "store_id" | "kind" | "name" | "scopes"> &
          Partial<McpConnection>;
        Update: Partial<McpConnection>;
        Relationships: [];
      };
      mcp_secrets: {
        Row: McpSecret;
        Insert: Pick<McpSecret, "hash" | "kind" | "connection_id"> &
          Partial<McpSecret>;
        Update: Partial<McpSecret>;
        Relationships: [];
      };
      mcp_activity: {
        Row: McpActivity;
        Insert: Pick<McpActivity, "connection_id" | "tool" | "summary" | "ok">;
        Update: Partial<McpActivity>;
        Relationships: [];
      };
      mcp_uploads: {
        Row: McpUpload;
        Insert: Pick<
          McpUpload,
          "connection_id" | "product_id" | "filename" | "size"
        > &
          Partial<McpUpload>;
        Update: Partial<McpUpload>;
        Relationships: [];
      };
      integration_tokens: {
        Row: IntegrationToken;
        Insert: Omit<IntegrationToken, "updated_at"> & { updated_at?: string };
        Update: Partial<IntegrationToken>;
        Relationships: [];
      };
      email_campaigns: {
        Row: EmailCampaign;
        Insert: Pick<EmailCampaign, "store_id" | "subject" | "body"> & Partial<EmailCampaign>;
        Update: Partial<EmailCampaign>;
        Relationships: [];
      };
      subscriber_storefronts: {
        Row: import("./subscribers").SubscriberStorefront;
        Insert: Pick<import("./subscribers").SubscriberStorefront, "subscriber_id" | "storefront_id" | "store_id"> & Partial<import("./subscribers").SubscriberStorefront>;
        Update: Partial<import("./subscribers").SubscriberStorefront>;
        Relationships: [];
      };
      email_senders: {
        Row: import("./email-automations-shared").EmailSender;
        Insert: Pick<import("./email-automations-shared").EmailSender, "store_id" | "domain" | "from_name" | "from_local" | "reply_to" | "postal_address" | "tenant"> & Partial<import("./email-automations-shared").EmailSender>;
        Update: Partial<import("./email-automations-shared").EmailSender>;
        Relationships: [];
      };
      email_automations: {
        Row: import("./email-automations-shared").EmailAutomation;
        Insert: Pick<import("./email-automations-shared").EmailAutomation, "store_id"> & Partial<import("./email-automations-shared").EmailAutomation>;
        Update: Partial<import("./email-automations-shared").EmailAutomation>;
        Relationships: [];
      };
      email_automation_steps: {
        Row: import("./email-automations-shared").AutomationStep;
        Insert: Pick<import("./email-automations-shared").AutomationStep, "id" | "store_id" | "automation_id" | "position" | "subject" | "body"> & Partial<import("./email-automations-shared").AutomationStep>;
        Update: Partial<import("./email-automations-shared").AutomationStep>;
        Relationships: [];
      };
      email_enrolments: {
        Row: import("./email-automations-shared").EmailEnrolment;
        Insert: Pick<import("./email-automations-shared").EmailEnrolment, "store_id" | "automation_id" | "subscriber_id"> & Partial<import("./email-automations-shared").EmailEnrolment>;
        Update: Partial<import("./email-automations-shared").EmailEnrolment>;
        Relationships: [];
      };
      email_sends: {
        Row: import("./email-automations-shared").EmailSend;
        Insert: Pick<import("./email-automations-shared").EmailSend, "store_id"> & Partial<import("./email-automations-shared").EmailSend>;
        Update: Partial<import("./email-automations-shared").EmailSend>;
        Relationships: [];
      };
      email_suppressions: {
        Row: { store_id: string; email: string; reason: "bounced" | "complained"; created_at: string };
        Insert: { store_id: string; email: string; reason: "bounced" | "complained" };
        Update: { reason?: "bounced" | "complained" };
        Relationships: [];
      };
      email_campaign_sends: {
        Row: EmailCampaignSend;
        Insert: Pick<EmailCampaignSend, "campaign_id" | "subscriber_id"> & Partial<EmailCampaignSend>;
        Update: Partial<EmailCampaignSend>;
        Relationships: [];
      };
      gift_cards: {
        Row: import("./gift-cards").GiftCard;
        Insert: Pick<import("./gift-cards").GiftCard, "store_id" | "initial_amount" | "balance" | "currency" | "status" | "source"> & Partial<import("./gift-cards").GiftCard>;
        Update: Partial<import("./gift-cards").GiftCard>;
        Relationships: [];
      };
      gift_card_redemptions: {
        Row: { id: string; gift_card_id: string; stripe_session_id: string; amount: number; created_at: string };
        Insert: { gift_card_id: string; stripe_session_id: string; amount: number; id?: string; created_at?: string };
        Update: Partial<{ gift_card_id: string; stripe_session_id: string; amount: number }>;
        Relationships: [];
      };
      rate_limits: {
        Row: { key: string; window_start: string; hits: number };
        Insert: { key: string; window_start: string; hits: number };
        Update: Partial<{ key: string; window_start: string; hits: number }>;
        Relationships: [];
      };
      saved_sections: {
        Row: { id: string; store_id: string; name: string; section: unknown; created_at: string };
        Insert: { store_id: string; name: string; section: unknown; id?: string; created_at?: string };
        Update: Partial<{ name: string; section: unknown }>;
        Relationships: [];
      };
      product_change_suggestions: {
        Row: ProductChangeSuggestion;
        Insert: Pick<ProductChangeSuggestion, "store_id" | "product_id" | "revision" | "document"> & Partial<ProductChangeSuggestion>;
        Update: Partial<Pick<ProductChangeSuggestion, "status" | "decided_at" | "decided_by">>;
        Relationships: [];
      };
      stock_alerts: {
        Row: { id: string; store_id: string; product_id: string; variant_id: string; email: string; created_at: string; notified_at: string | null };
        Insert: { store_id: string; product_id: string; variant_id: string; email: string; id?: string; created_at?: string; notified_at?: string | null };
        Update: Partial<{ notified_at: string | null }>;
        Relationships: [];
      };
      workspace_apps: {
        Row: import("./workspace-apps").WorkspaceApp;
        Insert: Pick<import("./workspace-apps").WorkspaceApp, "store_id" | "app_key"> & Partial<import("./workspace-apps").WorkspaceApp>;
        Update: Partial<import("./workspace-apps").WorkspaceApp>;
        Relationships: [];
      };
      affiliates: {
        Row: Affiliate;
        Insert: Pick<Affiliate, "store_id" | "code" | "name" | "commission_percent"> & Partial<Affiliate>;
        Update: Partial<Affiliate>;
        Relationships: [];
      };
      short_links: {
        Row: ShortLink;
        Insert: Pick<ShortLink, "store_id" | "slug"> & Partial<ShortLink>;
        Update: Partial<ShortLink>;
        Relationships: [];
      };
      reviews: {
        Row: ReviewRow;
        Insert: Pick<
          ReviewRow,
          "store_id" | "order_id" | "product_id" | "rating" | "display_name"
        > &
          Partial<ReviewRow>;
        Update: Partial<ReviewRow>;
        Relationships: [];
      };
      subscribers: {
        Row: Subscriber;
        Insert: Pick<Subscriber, "store_id" | "email" | "unsubscribe_token"> &
          Partial<Subscriber>;
        Update: Partial<Subscriber>;
        Relationships: [];
      };
      discount_codes: {
        Row: DiscountCode;
        Insert: Pick<DiscountCode, "store_id" | "code"> & Partial<DiscountCode>;
        Update: Partial<DiscountCode>;
        Relationships: [];
      };
      /** Visit ids, kept at most 7 days (lib/visits.ts). */
      store_visits: {
        Row: { id: string; store_id: string; storefront_id: string | null; source: string; day: string; created_at: string };
        Insert: { id: string; store_id: string; storefront_id?: string | null; source: string };
        Update: Record<string, never>;
        Relationships: [];
      };
      store_visit_days: {
        Row: VisitDay;
        Insert: VisitDay;
        Update: Partial<VisitDay>;
        Relationships: [];
      };
      short_link_clicks: {
        Row: ShortLinkClick;
        Insert: Pick<ShortLinkClick, "link_id"> & Partial<ShortLinkClick>;
        Update: Partial<ShortLinkClick>;
        Relationships: [];
      };
      stores: {
        Row: Store;
        Insert: Store;
        Update: Partial<Store>;
        Relationships: [];
      };
      shipping_rates: {
        Row: ShippingRate;
        Insert: ShippingRate;
        Update: Partial<ShippingRate>;
        Relationships: [];
      };
      shipping_profiles: {
        Row: ShippingProfile;
        Insert: ShippingProfile;
        Update: Partial<ShippingProfile>;
        Relationships: [];
      };
      product_variants: {
        Row: ProductVariant;
        Insert: Pick<
          ProductVariant,
          "id" | "store_id" | "product_id" | "price_amount"
        > &
          Partial<ProductVariant>;
        Update: Partial<ProductVariant>;
        Relationships: [];
      };
      products: {
        Row: CatalogProduct;
        Insert: Pick<CatalogProduct, "id" | "store_id" | "slug" | "name"> &
          Partial<CatalogProduct>;
        Update: Partial<CatalogProduct>;
        Relationships: [];
      };
      checkouts: {
        Row: Checkout;
        Insert: Omit<Checkout, "created_at"> & { created_at?: string };
        Update: Partial<Checkout>;
        Relationships: [];
      };
      orders: {
        Row: Order;
        Insert: Pick<
          Order,
          | "stripe_session_id"
          | "product_id"
          | "email"
          | "download_token_hash"
          | "token_expires_at"
        > &
          Partial<Order>;
        Update: Partial<Order>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      platform_customer_stats: { Args: Record<PropertyKey, never>; Returns: { store_id: string; products: number; published: number; orders: number; revenue: Record<string, number>; last_order: string | null; storefronts: number; domains: number; subscribers: number }[] };
      delete_workspace: { Args: { p_user_id: string; p_protected_user: string }; Returns: undefined };
      popup_campaign_count: { Args: { p_id: string; p_store: string; p_kind: string }; Returns: undefined };
      record_visit: { Args: { p_visit: string; p_store: string; p_storefront: string | null; p_source: string; p_viewed: string[]; p_added: string[] }; Returns: boolean };
      visit_report: { Args: { p_store: string; p_from: string; p_to: string; p_place: string | null; p_source: string | null; p_product: string | null }; Returns: import("./visit-path").VisitReport };
      record_plain_arrival: { Args: { p_store: string; p_storefront: string | null }; Returns: boolean };
      record_visit_checkout: { Args: { p_checkout: string; p_visit: string; p_store: string; p_storefront: string | null; p_source: string }; Returns: undefined };
      record_affiliate_click: { Args: { p_affiliate_id: string }; Returns: undefined };
      save_email_automation: { Args: { p_store_id: string; p_automation_id: string; p_stop_on_purchase: boolean; p_steps: unknown }; Returns: undefined };
      claim_email_enrolments: { Args: { p_limit: number; p_per_store: number; p_lease_seconds: number }; Returns: import("./email-automations-shared").EmailEnrolment[] };
      claim_marketing_email: {
        Args: { p_id: string; p_store_id: string; p_storefront_id: string | null; p_subscriber_id: string; p_sender_id: string | null; p_automation_id: string | null; p_step_id: string | null; p_enrolment_id: string | null; p_campaign_id: string | null; p_file_product_id: string | null; p_file_token_hash: string | null; p_file_expires_at: string | null };
        Returns: { result: "ok" | "duplicate" | "unsubscribed" | "off" | "today"; again_at: string | null }[];
      };
      email_agreed_since: { Args: { p_subscriber_id: string; p_storefront_id: string | null }; Returns: string | null };
      win_back_people: { Args: { p_store_id: string; p_storefront_id: string | null; p_automation_id: string; p_days: number }; Returns: { subscriber_id: string; occurrence: string }[] };
      start_email_series: { Args: { p_limit: number }; Returns: number };
      email_series_results: { Args: { p_store_id: string }; Returns: { automation_id: string; step_id: string; sent: number; clicked: number; unsubscribed: number; orders: number; revenue: Record<string, number> }[] };
      consume_email_file: { Args: { p_token_hash: string; p_max: number }; Returns: { store_id: string; product_id: string }[] };
      hit_rate_limit: { Args: { p_key: string; p_limit: number; p_window_seconds: number }; Returns: boolean };
      workspace_billing_usage: {Args:{p_store_id:string};Returns:{products:number;researchIdeas:number;storedBytes:number}};
      reserve_billing_checkout: {Args:{p_store_id:string;p_owner_id:string;p_livemode:boolean;p_plan:string;p_interval:string};Returns:import('./billing-plans').BillingAttempt[]};
      sync_workspace_billing: {Args:{p_store_id:string;p_livemode:boolean;p_subscription_id:string;p_plan:string;p_status:string;p_interval:string;p_trial_end:string|null;p_paid_through:string|null;p_cancel:boolean;p_observed_at:string};Returns:boolean};
      set_platform_feature: {
        Args: {
          p_environment: string;
          p_key: string;
          p_enabled: boolean;
          p_revision: number;
          p_actor: string;
          p_reason: string;
        };
        Returns: number;
      };
      save_storefront: {
        Args: {
          p_store_id: string;
          p_owner_id: string;
          p_id: string;
          p_revision: number;
          p_site: import("./store-site").StoreSite;
          p_publish: boolean;
        };
        Returns: number;
      };
      delete_store_product: {
        Args: {
          p_store_id: string;
          p_product_id: string;
          p_revision: number;
          p_confirm_name: string;
        };
        Returns: boolean;
      };
      consume_cart_download: {
        Args: { p_hash: string };
        Returns: CartDownload[];
      };
      reserve_stripe_onboarding_account: {
        Args: {
          p_store_id: string;
          p_owner_id: string;
          p_livemode: boolean;
          p_country: string;
          p_name: string;
          p_email: string;
        };
        Returns: StripeOnboardingAccount[];
      };
      activate_oauth_link_connection: {
        Args: {
          p_store_id: string;
          p_owner_id: string;
          p_account_id: string;
          p_livemode: boolean;
          p_charges_enabled: boolean;
          p_payouts_enabled: boolean;
          p_country: string;
          p_requirements: string[];
          p_attempt_hash: string;
        };
        Returns: string;
      };
      activate_v2_payment_connection: {
        Args: {
          p_store_id: string;
          p_owner_id: string;
          p_account_id: string;
          p_livemode: boolean;
          p_charges_enabled: boolean;
          p_payouts_enabled: boolean;
          p_country: string;
          p_requirements: string[];
          p_attempt_hash: string;
        };
        Returns: string;
      };
      disconnect_stripe_connection: {
        Args: { p_store_id: string; p_owner_id: string; p_livemode: boolean };
        Returns: boolean;
      };
      provision_workspace: {
        Args: { p_user_id: string; p_name: string; p_email: string };
        Returns: string;
      };
      consume_workspace_download: {
        Args: { p_token_hash: string };
        Returns: {
          product_id: string;
          product_snapshot: DeliveryProduct | null;
          store_id: string;
        }[];
      };
      consume_workspace_gift_download: {
        Args: { p_token_hash: string; p_max: number };
        Returns: { gift_product_id: string | null; store_id: string }[];
      };
      claim_domain_registration: {
        Args: { p_id: string };
        Returns: DomainPurchase[];
      };
      consume_gift_download: {
        Args: { p_token_hash: string; p_max: number };
        Returns: { gift_product_id: string | null }[];
      };
      switch_store_domain: {
        Args: { p_store_id: string; p_storefront_id: string | null; p_product_id: string | null; p_to: string | null };
        Returns: undefined;
      };
      record_short_link_click: {
        Args: {
          p_link_id: string;
          p_country: string | null;
          p_device: string | null;
          p_in_app: string | null;
        };
        Returns: undefined;
      };
      activate_payment_connection: {
        Args: {
          p_store_id: string;
          p_owner_id: string;
          p_account_id: string;
          p_livemode: boolean;
          p_charges_enabled: boolean;
          p_payouts_enabled: boolean;
          p_country: string;
          p_requirements: string[];
        };
        Returns: string;
      };
      consume_download: {
        Args: { p_token_hash: string };
        Returns: {
          product_id: string;
          product_snapshot: DeliveryProduct | null;
        }[];
      };
      claim_delivery: {
        Args: { p_session_id: string; p_lock_id: string; p_force?: boolean };
        Returns: Order[];
      };
      // supabase/migrations/20261113090000_store_editor.sql
      save_shipping_profile: {
        Args: {
          p_store_id: string;
          p_profile_id: string;
          p_name: string;
          p_rates: RateInput[];
        };
        Returns: string;
      };
      save_physical_store: {
        Args: {
          p_store_id: string;
          p_product_id: string;
          p_revision: number;
          p_product: Record<string, unknown>;
          p_variants: VariantInput[];
        };
        Returns: number;
      };
      save_store_details: { Args: { p_store_id: string; p_storefront_id: string; p_seen: Record<string, unknown>; p_details: Record<string, unknown> }; Returns: number };
      move_store_to_storefront: { Args: { p_store_id: string; p_product_id: string; p_storefront_id: string }; Returns: undefined };
      create_printful_draft: {
        Args: {
          p_store_id: string;
          p_product_id: string;
          p_request_key: string;
          p_storefront_id: string | null;
          p_product: Record<string, unknown>;
          p_variants: VariantInput[];
          p_design: Record<string, unknown>;
        };
        Returns: string;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
