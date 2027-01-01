import { differingDetails, mergeDetails, sameDetail } from "@/lib/store-details";
import {
  PLATFORM_FEATURES,
  type PlatformFeatureRow,
  type PlatformFeatureAudit,
} from "../lib/platform-feature-definitions";
import { randomUUID } from "node:crypto";
import { vi } from "vitest";
import type { Order } from "../lib/orders";
import type {
  CatalogProduct,
  Checkout,
  ProductVariant,
  ShippingProfile,
  ShippingRate,
  Store,
} from "../lib/catalog.types";
import { STORE_ID } from "../lib/store-config";
import type {
  PaymentConnection,
  PaymentOAuthAttempt,
  ProductPaymentRef,
} from "../lib/payment.types";
import type { StoreDomain } from "../lib/domain-types";
import type { DomainPurchase } from "../lib/domain-purchase.types";
import type {
  StorefrontRecord,
  StorefrontPreviewLink,
} from "../lib/storefront-record.types";
import { starterSite, type StoreSite } from "../lib/store-site";

type DbError = { code: string; message: string } | null;
type Result = { data: unknown; error: DbError; count?: number | null };
type Row = Record<string, unknown>;
export const OWNER_ID = "975ac870-5ab8-43a5-9d70-c051c42fc61f";
const featureDefaults = () =>
  ["production", "preview", "development"].flatMap((environment) =>
    Object.keys(PLATFORM_FEATURES).map(
      (key) =>
        ({
          environment,
          key,
          enabled: true,
          revision: 0,
          updated_at: new Date().toISOString(),
          updated_by: null,
        }) as PlatformFeatureRow,
    ),
  );
/** The database's follow_store_details trigger: storefront products follow their storefront's details. */
function followStoreDetails(p: Row, joined: boolean) {
  if (!p.storefront_id || p.kind !== "physical") return;
  const f = state.storefronts.find((f) => f.id === p.storefront_id && f.store_id === p.store_id);
  if (!f) return;
  const saved = (f.selling_details ?? {}) as Row, details = (saved.policies ?? {}) as Row, policies = (p.policies ?? {}) as Row;
  if (!Object.keys(details).length) {
    if ("version" in policies) f.selling_details = { ...saved, policies: Object.fromEntries(Object.entries(policies).filter(([key]) => key !== "version" && key !== "updatedAt")) };
  } else {
    p.own_details = [...new Set([...((p.own_details ?? []) as string[]), ...differingDetails(policies, details)])].sort();
    p.policies = mergeDetails(policies, details, p.own_details as string[], new Date().toISOString().slice(0, 10));
  }
  if (joined && !p.us_shipping && !((p.own_details ?? []) as string[]).includes("shipping")) p.us_shipping = saved.shipping ?? null;
}

export const state = {
  signup_events: [] as Record<string, unknown>[],
  billing_config: [false,true].map(livemode=>({livemode,enabled:false,prices:{},portal_configuration:null,grow_portal_configuration:null,founder_coupon:null,automatic_tax:false})) as Row[],
  workspace_billing: [] as Row[],
  billing_checkouts: [] as Row[],
  billing_founders: [] as Row[],
  billing_events: [] as Row[],
  platform_features: featureDefaults(),
  platform_feature_audit: [] as PlatformFeatureAudit[],
  storefronts: [] as StorefrontRecord[],
  storefront_preview_links: [] as StorefrontPreviewLink[],
  cj_connections: [] as Row[],
  checklist_ticks: [] as Row[],
  search_console_sites: [] as Row[],
  pinterest_storefronts: [] as Row[],
  cart_downloads: [] as Row[],
  stripe_onboarding_accounts: [] as Row[],
  v2Accounts: new Map<string, Row>(),
  domain_purchases: [] as DomainPurchase[],
  store_domains: [] as StoreDomain[],
  orders: [] as Order[],
  products: [] as CatalogProduct[],
  checkouts: [] as Checkout[],
  stores: [] as Store[],
  payment_connections: [] as PaymentConnection[],
  payment_oauth_attempts: [] as PaymentOAuthAttempt[],
  product_payment_refs: [] as ProductPaymentRef[],
  product_variants: [] as ProductVariant[],
  shipping_rates: [] as ShippingRate[],
  shipping_profiles: [] as ShippingProfile[],
  research_products: [] as Row[],
  integration_tokens: [] as Row[],
  mcp_clients: [] as Row[],
  mcp_connections: [] as Row[],
  mcp_secrets: [] as Row[],
  mcp_activity: [] as Row[],
  mcp_uploads: [] as Row[],
  short_links: [] as Row[],
  short_link_clicks: [] as Row[],
  discount_codes: [] as Row[],
  sales: [] as Row[],
  subscribers: [] as Row[],
  subscriber_storefronts: [] as Row[],
  reviews: [] as Row[],
  email_campaigns: [] as Row[],
  popup_campaigns: [] as Row[],
  pinterest_pins: [] as Row[],
  email_campaign_sends: [] as Row[],
  email_senders: [] as Row[],
  email_automations: [] as Row[],
  email_automation_steps: [] as Row[],
  email_enrolments: [] as Row[],
  email_sends: [] as Row[],
  email_suppressions: [] as Row[],
  affiliates: [] as Row[],
  gift_cards: [] as Row[],
  gift_card_redemptions: [] as Row[],
  workspace_apps: [] as Row[],
  product_change_suggestions: [] as Row[],
  printful_connections: [] as Row[],
  printful_mockup_jobs: [] as Row[],
  printful_products: [] as Row[],
  pinterest_connections: [] as Row[],
  google_merchant_connections: [] as Row[],
  google_merchant_storefronts: [] as Row[],
  rate_limits: [] as Row[],
  saved_sections: [] as Row[],
  stock_alerts: [] as Row[],
  store_visits: [] as Row[],
  platform_settings: [] as Row[],
  integration_alerts: [] as Row[],
  /** Payments a domain checkout holds; tests put them here. */
  paymentIntents: new Map<string, Row>(),
  /** Calls to the visit-counting functions, which only the database can run. */
  visitCalls: [] as { name: string; args: Row }[],
  /** Request counts by key for hit_rate_limit (lib/rate-limit.ts). */
  rateLimitHits: new Map<string, number>(),
  dbError: false,
  insertError: null as DbError,
  markSentError: false,
  stripeProducts: new Map<string, Row>(),
  stripePrices: new Map<string, Row>(),
  sessions: new Map<string, Row>(),
  stripeShippingRates: new Map<string, Row>(),
};
export function seedOrder(overrides: Partial<Order> = {}): Order {
  const order: Order = {
    id: randomUUID(),
    stripe_session_id: "cs_test_purchase",
    product_id: "lead-to-kickoff",
    email: "buyer@example.com",
    amount_total: 2900,
    currency: "usd",
    download_token_hash: "a".repeat(64),
    download_count: 0,
    max_downloads: 5,
    token_expires_at: new Date(Date.now() + 86400_000).toISOString(),
    email_status: "pending",
    email_sent_at: null,
    created_at: new Date().toISOString(),
    delivery_lock_id: null,
    delivery_locked_until: null,
    store_id: STORE_ID,
    product_snapshot: null,
    ...overrides,
  };
  state.orders.push(order);
  return order;
}
export function seedProduct(
  overrides: Partial<CatalogProduct> = {},
): CatalogProduct {
  const product: CatalogProduct = {
    id: randomUUID(),
    store_id: STORE_ID,
    slug: "studio-kit",
    name: "Studio Kit",
    tagline: "A useful kit.",
    description: "Practical resources for your studio.",
    includes: ["A guide", "Templates"],
    status: "published",
    stripe_product_id: "prod_seed",
    stripe_price_id: "price_seed",
    price_amount: 2900,
    currency: "usd",
    stripe_livemode: false,
    storage_path: `${STORE_ID}/kit/file.pdf`,
    download_filename: "Studio-Kit.pdf",
    templates_url: null,
    cover_path: null,
    cover_type: null,
    sort_order: 0,
    revision: 1,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    kind: "digital",
    theme: null,
    brand: {},
    page: null,
    shipping_profile_id: null,
    deleted_at: null,
    storefront_id: null,
    ...overrides,
  };
  state.products.push(product);
  if (product.stripe_product_id)
    state.stripeProducts.set(product.stripe_product_id, {
      id: product.stripe_product_id,
      name: product.name,
      livemode: false,
      metadata: { store_id: product.store_id, product_id: product.id },
    });
  if (product.stripe_price_id)
    state.stripePrices.set(product.stripe_price_id, {
      id: product.stripe_price_id,
      unit_amount: product.price_amount,
      currency: product.currency,
      active: true,
      livemode: false,
      type: "one_time",
      product: product.stripe_product_id,
    });
  return product;
}
export function seedStorefront(
  site: StoreSite = starterSite("Studio", "catalog"),
  storeId = STORE_ID,
  published = true,
) {
  const row: StorefrontRecord = {
    id: site.id ?? randomUUID(),
    store_id: storeId,
    is_primary: !state.storefronts.some(
      (f) => f.store_id === storeId && !f.deleted_at,
    ),
    site_draft: site,
    site_published: published ? site : null,
    revision: 0,
    published_at: published ? new Date().toISOString() : null,
    deleted_at: null,
    created_at: new Date().toISOString(),
  };
  row.site_draft = { ...site, id: row.id };
  if (published) row.site_published = row.site_draft;
  state.storefronts.push(row);
  mirrorStorefront(row);
  for (const p of state.products)
    if (p.store_id === storeId && site.productIds.includes(p.id))
      p.storefront_id = row.id;
  return row;
}
function mirrorStorefront(row: StorefrontRecord) {
  const store = state.stores.find((s) => s.id === row.store_id);
  if (store && row.is_primary)
    Object.assign(store, {
      site_draft: row.deleted_at ? null : row.site_draft,
      site_published: row.deleted_at ? null : row.site_published,
      site_revision: row.revision,
      site_published_at: row.published_at,
    });
}
function rows(table: string): Row[] {
  if (table === "domain_purchases")
    return state.domain_purchases as unknown as Row[];
  if (table === "store_domains") {
    // The column's default, for tests written before a store could have more than one domain.
    for (const row of state.store_domains) row.role ??= "primary";
    return state.store_domains as unknown as Row[];
  }
  if (
    ![
      "platform_features",
      "billing_config","workspace_billing","billing_checkouts","billing_founders","billing_events",
      "platform_feature_audit",
      "storefronts",
      "storefront_preview_links",
      "cart_downloads",
      "stripe_onboarding_accounts",
      "signup_events",
      "orders",
      "products",
      "checkouts",
      "stores",
      "payment_connections",
      "payment_oauth_attempts",
      "product_payment_refs",
      "product_variants",
      "shipping_rates",
      "shipping_profiles",
      "research_products",
      "integration_tokens",
      "mcp_clients",
      "mcp_connections",
      "mcp_secrets",
      "mcp_activity",
      "mcp_uploads",
      "short_links",
      "short_link_clicks",
      "discount_codes",
      "sales",
      "subscribers",
      "subscriber_storefronts",
      "reviews",
      "email_campaigns",
      "popup_campaigns",
      "pinterest_pins",
      "email_campaign_sends",
      "email_senders",
      "email_automations",
      "email_automation_steps",
      "email_enrolments",
      "email_sends",
      "email_suppressions",
      "affiliates",
      "gift_cards",
      "gift_card_redemptions",
      "workspace_apps",
      "printful_connections",
      "cj_connections",
      "checklist_ticks",
      "search_console_sites",
      "pinterest_storefronts",
      "printful_mockup_jobs",
      "printful_products",
      "pinterest_connections",
      "google_merchant_connections",
      "google_merchant_storefronts",
      "rate_limits",
      "saved_sections",
      "stock_alerts",
      "product_change_suggestions",
      "store_visits",
      "platform_settings",
      "integration_alerts",
    ].includes(table)
  )
    throw new Error(`Unexpected table: ${table}`);
  return state[table as "orders"] as unknown as Row[];
}
/** The database's own rules for a domain purchase (supabase/migrations/20270108090000_domain_purchase_holds.sql). */
const PURCHASE_STEPS: Record<string, string[]> = {
  checkout_pending: ["paid", "expired"], paid: ["registering"],
  registering: ["registration_pending", "registered", "registration_failed", "registration_unknown"],
  registration_pending: ["registered", "registration_failed", "registration_unknown"],
  registration_unknown: ["registration_pending", "registered", "registration_failed"],
  registration_failed: ["refund_pending"], refund_pending: ["refunded", "refund_failed"], refund_failed: ["refund_pending"],
};
function purchaseAllowed(old: Row, next: Row) {
  const status = String(next.status), kept = ["stripe_session_id", "stripe_payment_intent_id", "registrar_order_id", "stripe_refund_id", "payment_captured_at"];
  if (kept.some((key) => old[key] && next[key] !== old[key])) return false;
  if (old.status !== status && !PURCHASE_STEPS[String(old.status)]?.includes(status)) return false;
  if (status === "refunded" && !next.stripe_refund_id && next.refund_kind !== "released") return false;
  if (status === "registration_pending" && !next.registrar_order_id) return false;
  if (status === "registered" && !next.registrar_order_id && !next.submitted_at) return false;
  return ["checkout_pending", "expired"].includes(status) || !!(next.stripe_session_id && next.stripe_payment_intent_id);
}

class Query implements PromiseLike<Result> {
  operation = "select";
  values: Row = {};
  filters: [string, unknown][] = [];
  sorting: [string, boolean][] = [];
  rowLimit = Infinity;
  within: [string, unknown[]][] = [];
  notNull: string[] = [];
  anyOf: string[] = [];
  greater: [string, unknown][] = [];
  atLeast: [string, unknown][] = [];
  less: [string, unknown][] = [];
  different: [string, unknown][] = [];
  alike: [string, string][] = [];
  nulls: [string, unknown][] = [];
  offset = 0;
  counting = false;
  headOnly = false;
  ignoreDuplicates = false;
  constructor(public table: string) {}
  insert(values: Row) {
    this.operation = "insert";
    this.values = values;
    return this;
  }
  upsert(values: Row, options?: { ignoreDuplicates?: boolean }) {
    this.operation = "upsert";
    this.values = values;
    this.ignoreDuplicates = !!options?.ignoreDuplicates;
    return this;
  }
  update(values: Row) {
    this.operation = "update";
    this.values = values;
    return this;
  }
  delete(options?: { count?: string }) {
    this.operation = "delete";
    this.counting = !!options?.count;
    return this;
  }
  select(_columns?: string, options?: { count?: string; head?: boolean }) {
    this.counting = !!options?.count;
    this.headOnly = !!options?.head;
    return this;
  }
  range(from: number, to: number) {
    this.offset = from;
    this.rowLimit = to - from + 1;
    return this;
  }
  eq(key: string, value: unknown) {
    this.filters.push([key, value]);
    return this;
  }
  // Like Postgres: a column that was never set is null.
  is(key: string, value: unknown) {
    this.nulls.push([key, value]);
    return this;
  }
  neq(key: string, value: unknown) {
    this.different.push([key, value]);
    return this;
  }
  ilike(key: string, value: string) {
    this.alike.push([key, value.replace(/\\/g, "").toLowerCase()]);
    return this;
  }
  gt(key: string, value: unknown) {
    this.greater.push([key, value]);
    return this;
  }
  lt(key: string, value: unknown) {
    this.less.push([key, value]);
    return this;
  }
  gte(key: string, value: unknown) {
    this.atLeast.push([key, value]);
    return this;
  }
  in(key: string, values: unknown[]) {
    this.within.push([key, values]);
    return this;
  }
  not(key: string, operator: string, value: unknown) {
    if (operator === "is" && value === null) this.notNull.push(key);
    return this;
  }
  // Only the `column.ilike.%text%` form, comma separated: all the search needs.
  or(expression: string) {
    this.anyOf.push(expression);
    return this;
  }
  order(key: string, options?: { ascending?: boolean }) {
    this.sorting.push([key, options?.ascending !== false]);
    return this;
  }
  limit(value: number) {
    this.rowLimit = value;
    return this;
  }
  single() {
    return Promise.resolve(this.execute(true));
  }
  maybeSingle() {
    return Promise.resolve(this.execute(true));
  }
  execute(single = false): Result {
    if (state.dbError)
      return {
        data: null,
        error: { code: "08000", message: "Database unavailable" },
      };
    const tableRows = rows(this.table);
    if (this.operation === "upsert" && this.table === "email_campaign_sends") {
      for (const value of (Array.isArray(this.values) ? this.values : [this.values]) as Row[]) {
        const existing = tableRows.find((row) => row.campaign_id === value.campaign_id && row.subscriber_id === value.subscriber_id);
        if (existing) { if (!this.ignoreDuplicates) Object.assign(existing, value); }
        else tableRows.push({ sent_at: new Date().toISOString(), ...value });
      }
      return { data: null, error: null };
    }
    if (this.operation === "upsert" && this.table === "checklist_ticks") {
      const existing = tableRows.find((row) => row.store_id === this.values.store_id && row.scope === this.values.scope && row.item === this.values.item);
      if (existing) Object.assign(existing, this.values); else tableRows.push({ ...this.values });
      return { data: null, error: null };
    }
    if (this.operation === "upsert" && (this.table === "search_console_sites" || this.table === "pinterest_storefronts")) {
      const key = this.table === "pinterest_storefronts" ? "storefront_id" : "place";
      const existing = tableRows.find((row) => row.store_id === this.values.store_id && row[key] === this.values[key]);
      if (existing) Object.assign(existing, this.values); else tableRows.push({ ...this.values });
      return { data: null, error: null };
    }
    if (this.operation === "upsert" && (this.table === "platform_settings" || this.table === "integration_alerts")) {
      const keys = this.table === "platform_settings" ? ["environment", "key"] : ["provider"];
      const existing = tableRows.find((row) => keys.every((key) => row[key] === this.values[key]));
      if (existing) Object.assign(existing, this.values); else tableRows.push({ ...this.values });
      return { data: null, error: null };
    }
    if (this.operation === "upsert" && this.table === "email_suppressions") {
      const existing = tableRows.find((row) => row.store_id === this.values.store_id && row.email === this.values.email);
      if (existing) Object.assign(existing, this.values); else tableRows.push({ created_at: new Date().toISOString(), ...this.values });
      return { data: null, error: null };
    }
    if (this.operation === "upsert" && this.table === "subscriber_storefronts") {
      const existing = tableRows.find((row) => row.subscriber_id === this.values.subscriber_id && row.storefront_id === this.values.storefront_id);
      if (existing) Object.assign(existing, this.values);
      else tableRows.push({ confirmed_at: null, confirm_token_hash: null, confirm_expires_at: null, last_sent_at: null, created_at: new Date().toISOString(), ...this.values });
      return { data: null, error: null };
    }
    if (this.operation === "upsert" && (this.table === "google_merchant_connections" || this.table === "google_merchant_storefronts")) {
      const key = this.table === "google_merchant_connections" ? "store_id" : "storefront_id";
      const existing = tableRows.find((row) => row[key] === this.values[key]);
      if (existing) Object.assign(existing, this.values);
      else tableRows.push(this.table === "google_merchant_connections" ? { ...this.values }
        : { account_id: null, account_name: null, verify_code: null, website: null, claimed_at: null, data_source: null, data_source_ours: false, last_fetch_at: null, ...this.values });
      return { data: null, error: null };
    }
    if (this.operation === "upsert" && this.table === "workspace_apps") {
      const existing = tableRows.find((row) => row.store_id === this.values.store_id && row.app_key === this.values.app_key);
      if (existing) { if (!this.ignoreDuplicates) Object.assign(existing, this.values); }
      else tableRows.push({ installed_at: new Date().toISOString(), installed_by: null, ...this.values });
      return { data: null, error: null };
    }
    if (this.operation === "upsert") {
      const existing =
        this.table === "cart_downloads"
          ? tableRows.find(
              (row) =>
                row.order_id === this.values.order_id &&
                row.product_id === this.values.product_id,
            )
          : this.table === "integration_tokens"
            ? tableRows.find((row) => row.provider === this.values.provider)
            : this.table === "mcp_clients"
              ? tableRows.find((row) => row.client_id === this.values.client_id)
              : tableRows.find(
                  (row) =>
                    row.connection_id === this.values.connection_id &&
                    row.product_id === this.values.product_id,
                );
      if (existing) Object.assign(existing, this.values);
      else
        tableRows.push({
          ...(this.table === "cart_downloads"
            ? { id: randomUUID(), download_count: 0 }
            : {}),
          created_at: new Date().toISOString(),
          ...this.values,
        });
      return { data: null, error: null };
    }
    if (this.operation === "insert") {
      if (state.insertError) return { data: null, error: state.insertError };
      if (Array.isArray(this.values)) {
        const rows = (this.values as Row[]).map((values) => ({
          created_at: new Date().toISOString(),
          ...values,
        }));
        tableRows.push(...rows);
        return { data: rows.map((row) => ({ ...row })), error: null };
      }
      if (
        tableRows.some(
          (row) =>
            (this.values.id !== undefined && row.id === this.values.id) ||
            (this.table === "orders" &&
              (row.stripe_session_id === this.values.stripe_session_id ||
                (this.values.download_token_hash != null &&
                  row.download_token_hash ===
                    this.values.download_token_hash))) ||
            (this.table === "products" &&
              row.store_id === this.values.store_id &&
              row.slug === this.values.slug) ||
            (this.table === "short_links" && row.slug === this.values.slug &&
              (row.store_id === this.values.store_id || (row.on_platform !== false && this.values.on_platform !== false))) ||
            (this.table === "affiliates" && row.code === this.values.code) ||
            (this.table === "gift_card_redemptions" && row.stripe_session_id === this.values.stripe_session_id) ||
            (this.table === "discount_codes" &&
              row.store_id === this.values.store_id &&
              row.code === this.values.code) ||
            (this.table === "subscribers" &&
              row.store_id === this.values.store_id &&
              row.email === this.values.email) ||
            (this.table === "email_senders" && row.domain === this.values.domain) ||
            (this.table === "store_domains" && (row.hostname === this.values.hostname || (row.role !== "previous" && (row.role ?? "primary") === (this.values.role ?? "primary") &&
              ((!!row.storefront_id && row.storefront_id === this.values.storefront_id) || (!!row.product_id && row.product_id === this.values.product_id && row.store_id === this.values.store_id))))) ||
            (this.table === "email_enrolments" && row.automation_id === this.values.automation_id && row.subscriber_id === this.values.subscriber_id && (row.occurrence ?? "once") === (this.values.occurrence ?? "once")) ||
            (this.table === "email_sends" && row.subscriber_id === this.values.subscriber_id &&
              ((this.values.step_id != null && row.step_id === this.values.step_id) || (this.values.campaign_id != null && row.campaign_id === this.values.campaign_id))) ||
            (this.table === "reviews" && row.order_id === this.values.order_id) ||
            (this.table === "stock_alerts" && row.variant_id === this.values.variant_id && row.email === this.values.email),
        )
      ) {
        return {
          data: null,
          error: { code: "23505", message: "Unique violation" },
        };
      }
      let data;
      if (this.table === "orders")
        data = seedOrder(this.values as Partial<Order>);
      else if (this.table === "products") {
        const f = this.values.storefront_id
          ? state.storefronts.find(
              (f) =>
                f.id === this.values.storefront_id &&
                f.store_id === this.values.store_id &&
                !f.deleted_at &&
                f.site_draft,
            )
          : null;
        if (this.values.storefront_id && !f)
          return {
            data: null,
            error: { code: "PT409", message: "Storefront unavailable" },
          };
        data = seedProduct({
          status: "draft",
          revision: 0,
          stripe_price_id: null,
          stripe_product_id: null,
          storage_path: null,
          download_filename: null,
          ...this.values,
        } as Partial<CatalogProduct>);
        followStoreDetails(data as Row, true);
        if (f?.site_draft) {
          f.site_draft = {
            ...f.site_draft,
            productIds: [...f.site_draft.productIds, data.id],
          };
          f.revision++;
          mirrorStorefront(f);
        }
      } else {
        const defaults: Row =
          this.table === "storefronts"
            ? {
                id: randomUUID(),
                revision: 0,
                is_primary: false,
                site_draft: null,
                site_published: null,
                published_at: null,
                deleted_at: null,
              }
            : this.table === "printful_mockup_jobs"
              ? { id: randomUUID(), status: "queued", provider_task_id: null, attempts: 0, mockups: [], problem: null,
                  lease_until: "-infinity", next_attempt_at: new Date().toISOString(), created_at: new Date().toISOString(), dispatched_at: null }
            : this.table === "saved_sections" || this.table === "stock_alerts"
              ? { id: randomUUID(), ...(this.table === "stock_alerts" ? { notified_at: null } : {}) }
              : this.table === "storefront_preview_links"
              ? { id: randomUUID(), revoked_at: null }
              : this.table === "mcp_connections"
                ? {
                    id: randomUUID(),
                    last_used_at: null,
                    revoked_at: null,
                    client_id: null,
                  }
                : this.table === "domain_purchases"
                  ? {
                      updated_at: new Date().toISOString(),
                      stripe_session_id: null,
                      stripe_payment_intent_id: null,
                      stripe_refund_id: null,
                      registrar_order_id: null,
                      failure_code: null,
                      registered_at: null,
                      kind: "registration",
                      renews_from: null,
                      expires_at: null,
                      expiry_notice: null,
                      payment_captured_at: null,
                      submitted_at: null,
                      failure_message: null,
                      payment_error: null,
                      refund_kind: null,
                      refund_reference: null,
                      returned_at: null,
                      failure_emailed_at: null,
                    }
                  : this.table === "mcp_uploads"
                    ? { id: randomUUID() }
                    : this.table === "mcp_activity"
                      ? { id: tableRows.length + 1 }
                      : this.table === "mcp_secrets"
                        ? { details: {}, expires_at: null, used_at: null }
                        : this.table === "reviews"
                          ? {
                              id: randomUUID(),
                              status: "pending",
                              title: null,
                              body: null,
                              approved_at: null,
                              marketing_ok: null,
                              marketing_answered_at: null,
                              verified: false,
                              updated_at: new Date().toISOString(),
                            }
                          : this.table === "subscribers"
                            ? {
                                id: randomUUID(),
                                consent_text: null,
                                consented_at: null,
                                unsubscribed_at: null,
                                download_count: 0,
                                updated_at: new Date().toISOString(),
                              }
                            : this.table === "discount_codes"
                              ? {
                                  id: randomUUID(),
                                  active: true,
                                  label: null,
                                  scope: "all",
                                  storefront_id: null,
                                  collection_id: null,
                                  product_ids: [],
                                  starts_at: null,
                                  sale_id: null,
                                  updated_at: new Date().toISOString(),
                                }
                              : this.table === "popup_campaigns"
                                ? { id: randomUUID(), views: 0, clicks: 0, signups: 0, status: "draft", sale_id: null }
                              : this.table === "sales"
                                ? { id: randomUUID(), link_id: null, started_at: null, stopped_at: null }
                              : this.table === "email_campaigns"
                                ? {
                                    id: randomUUID(),
                                    button_label: null,
                                    button_url: null,
                                    status: "draft",
                                    recipients: 0,
                                    sent_count: 0,
                                    sent_at: null,
                                    updated_at: new Date().toISOString(),
                                  }
                              : this.table === "gift_cards" || this.table === "gift_card_redemptions"
                                ? { id: randomUUID(), updated_at: new Date().toISOString() }
                              : this.table === "affiliates"
                                ? {
                                    id: randomUUID(),
                                    email: null,
                                    product_id: null,
                                    storefront_id: null,
                                    collection_id: null,
                                    active: true,
                                    clicks: 0,
                                    last_clicked_at: null,
                                    paid_out: 0,
                                    updated_at: new Date().toISOString(),
                                  }
                              : this.table === "short_links"
                                ? {
                                    id: randomUUID(),
                                    product_id: null,
                                    storefront_id: null,
                                    collection_id: null,
                                    on_platform: true,
                                    source: "tiktok",
                                    label: null,
                                    active: true,
                                    clicks: 0,
                                    last_clicked_at: null,
                                    updated_at: new Date().toISOString(),
                                  }
                                : {};
        data = {
          created_at: new Date().toISOString(),
          ...defaults,
          ...this.values,
        };
        tableRows.push(data);
        if (this.table === "storefronts")
          mirrorStorefront(data as unknown as StorefrontRecord);
      }
      return { data: { ...data }, error: null };
    }
    let matches = tableRows.filter(
      (row) =>
        this.filters.every(([key, value]) => row[key] === value) &&
        this.different.every(([key, value]) => row[key] !== value) &&
        this.alike.every(([key, value]) => String(row[key] ?? "").toLowerCase() === value) &&
        this.greater.every(
          ([key, value]) => String(row[key]) > String(value),
        ) &&
        this.atLeast.every(
          ([key, value]) =>
            row[key] != null && String(row[key]) >= String(value),
        ) &&
        this.less.every(
          ([key, value]) =>
            row[key] != null && String(row[key]) < String(value),
        ) &&
        this.nulls.every(([key, value]) => (row[key] ?? null) === value) &&
        this.within.every(([key, values]) => values.includes(row[key])) &&
        this.notNull.every((key) => row[key] != null) &&
        this.anyOf.every((expression) =>
          expression.split(",").some((term) => {
            const [column, , pattern] = term.split(/\.(ilike)\./);
            const needle = (pattern ?? "").replace(/%/g, "").toLowerCase();
            return String(row[column] ?? "").toLowerCase().includes(needle);
          }),
        ),
    );
    if (this.operation === "delete") {
      const doomed = new Set(matches);
      state[this.table as "research_products"] = tableRows.filter(
        (row) => !doomed.has(row),
      );
      return { data: null, error: null, ...(this.counting ? { count: doomed.size } : {}) };
    }
    if (this.operation === "update") {
      if (state.markSentError && this.values.email_status === "sent")
        return {
          data: null,
          error: { code: "08000", message: "Write failed" },
        };
      if (this.table === "domain_purchases" && matches.some((row) => !purchaseAllowed(row, { ...row, ...this.values })))
        return { data: null, error: { code: "23514", message: "Domain purchase rule" } };
      matches.forEach((row) => Object.assign(row, this.values));
      // What the database's own trigger does to a purchase that is over.
      if (this.table === "domain_purchases") for (const row of matches) {
        if (["registered", "refunded", "expired"].includes(String(row.status))) row.contact = null;
        if (row.status === "refunded") row.returned_at ??= new Date().toISOString();
      }
      if (this.table === "storefronts")
        matches.forEach((row) =>
          mirrorStorefront(row as unknown as StorefrontRecord),
        );
    }
    matches = matches
      .toSorted((a, b) => {
        for (const [key, asc] of this.sorting) {
          const comparison = a[key] === b[key] ? 0 : a[key]! > b[key]! ? 1 : -1;
          if (comparison) return asc ? comparison : -comparison;
        }
        return 0;
      });
    const total = matches.length;
    matches = matches.slice(this.offset, this.offset + this.rowLimit);
    const copies = matches.map((row) => ({ ...row }));
    if (this.counting) return { data: this.headOnly ? null : copies, error: null, count: total };
    return { data: single ? (copies[0] ?? null) : copies, error: null };
  }
  then<TResult1 = Result, TResult2 = never>(
    onfulfilled?: ((value: Result) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): PromiseLike<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }
}
export const signUrl = vi.fn();
export const upload = vi.fn();
export const storageDownload = vi.fn();
export const storageExists = vi.fn();
export const signedUpload = vi.fn();
export const storageInfo = vi.fn();
export const storageList = vi.fn();
export const storageRemove = vi.fn();
export const storageCopy = vi.fn();
export const rpc = vi.fn(async (name: string, args: Row) => {
  if (state.dbError) return { data: null, error: { code: "08000" } };
  if (name === "hit_rate_limit") {
    const hits = (state.rateLimitHits.get(String(args.p_key)) ?? 0) + 1;
    state.rateLimitHits.set(String(args.p_key), hits);
    return { data: hits <= Number(args.p_limit), error: null };
  }
  if (name === "popup_campaign_count") {
    const row = state.popup_campaigns.find((p) => p.id === args.p_id && p.store_id === args.p_store && p.status === "live") as Record<string, unknown> | undefined;
    const column = `${args.p_kind}s`;
    if (row) row[column] = Number(row[column] ?? 0) + 1;
    return { data: null, error: null };
  }
  if (["record_visit", "record_plain_arrival", "record_visit_checkout"].includes(name)) {
    state.visitCalls.push({ name, args });
    return { data: true, error: null };
  }
  if (name === "record_affiliate_click") {
    const row = state.affiliates.find((a) => a.id === args.p_affiliate_id && a.active);
    if (row) { row.clicks = Number(row.clicks) + 1; row.last_clicked_at = new Date().toISOString(); }
    return { data: null, error: null };
  }
  if(name==='workspace_billing_usage')return{data:{products:state.products.filter(p=>p.store_id===args.p_store_id).length,researchIdeas:0,storedBytes:0},error:null};
  if(name==='reserve_billing_checkout'){
    if(!state.stores.some(s=>s.id===args.p_store_id&&s.owner_user_id===args.p_owner_id))return{data:null,error:{code:'42501'}};
    let row=state.workspace_billing.find(r=>r.store_id===args.p_store_id&&r.livemode===args.p_livemode);
    if(!row){row={store_id:args.p_store_id,livemode:args.p_livemode,customer_id:null,subscription_id:null,plan:'build',status:'none',trial_used:false,trial_end:null,paid_through:null,risk_hold:false,created_at:new Date().toISOString()};state.workspace_billing.push(row)}
    if(['active','trialing','incomplete','past_due','paused','unpaid'].includes(String(row.status)))return{data:null,error:{code:'PT409',message:'Manage your existing subscription first.'}};
    let attempt=state.billing_checkouts.find(a=>a.store_id===args.p_store_id&&a.livemode===args.p_livemode);
    if(attempt&&['open','pending'].includes(String(attempt.state)))return{data:[structuredClone(attempt)],error:null};
    const config=state.billing_config.find(c=>c.livemode===args.p_livemode)!;
    attempt={store_id:args.p_store_id,livemode:args.p_livemode,id:randomUUID(),owner_id:args.p_owner_id,plan:args.p_plan,interval:args.p_interval,price_id:(config.prices as Row)[String(args.p_plan)+'_'+String(args.p_interval)],coupon_id:args.p_interval==='month'&&args.p_plan==='launch'?config.founder_coupon:null,trial_days:row.trial_used?0:14,stripe_session_id:null,state:'pending',created_at:new Date().toISOString()};
    state.billing_checkouts=state.billing_checkouts.filter(a=>a.store_id!==args.p_store_id||a.livemode!==args.p_livemode);state.billing_checkouts.push(attempt);return{data:[structuredClone(attempt)],error:null};
  }
  if(name==='sync_workspace_billing'){
    const row=state.workspace_billing.find(r=>r.store_id===args.p_store_id&&r.livemode===args.p_livemode);
    if(!row)return{data:false,error:null};
    if(row.last_observed_at&&String(row.last_observed_at)>String(args.p_observed_at))return{data:false,error:null};
    Object.assign(row,{subscription_id:args.p_subscription_id,plan:args.p_plan,status:args.p_status,interval:args.p_interval,trial_used:row.trial_used||!!args.p_trial_end,trial_end:args.p_trial_end,paid_through:args.p_paid_through??row.paid_through,cancel_at_period_end:args.p_cancel,last_observed_at:args.p_observed_at});return{data:true,error:null};
  }
  if (name === "set_platform_feature") {
    const row = state.platform_features.find(
      (r) => r.environment === args.p_environment && r.key === args.p_key,
    );
    if (!row || row.revision !== args.p_revision)
      return { data: null, error: { code: "PT409" } };
    if (row.enabled === args.p_enabled)
      return { data: row.revision, error: null };
    state.platform_feature_audit.push({
      id: randomUUID(),
      environment: row.environment,
      key: row.key,
      previous_enabled: row.enabled,
      enabled: args.p_enabled as boolean,
      revision: row.revision + 1,
      actor_id: args.p_actor as string,
      reason: args.p_reason as string,
      created_at: new Date().toISOString(),
    });
    row.enabled = args.p_enabled as boolean;
    row.revision++;
    row.updated_by = args.p_actor as string;
    row.updated_at = new Date().toISOString();
    return { data: row.revision, error: null };
  }
  if (name === "save_storefront") {
    if (
      !state.stores.some(
        (s) => s.id === args.p_store_id && s.owner_user_id === args.p_owner_id,
      )
    )
      return { data: null, error: { code: "PT403" } };
    const f = state.storefronts.find(
        (f) =>
          f.id === args.p_id && f.store_id === args.p_store_id && !f.deleted_at,
      ),
      site = args.p_site as StoreSite;
    if (!f || f.revision !== args.p_revision)
      return { data: null, error: { code: "PT409" } };
    const ps = state.products.filter(
      (p) =>
        p.store_id === args.p_store_id &&
        !p.deleted_at &&
        site.productIds.includes(p.id) &&
        (!p.storefront_id || p.storefront_id === f.id),
    );
    if (ps.length !== site.productIds.length)
      return { data: null, error: { code: "PT409" } };
    ps.forEach((p) => {
      const joined = p.storefront_id !== f.id;
      p.storefront_id = f.id;
      if (joined) followStoreDetails(p as unknown as Row, true);
    });
    f.site_draft = site;
    f.revision++;
    if (args.p_publish) {
      f.site_published = site;
      f.published_at = new Date().toISOString();
    }
    mirrorStorefront(f);
    return { data: f.revision, error: null };
  }
  if (name === "consume_cart_download") {
    const row = state.cart_downloads.find(
      (r) =>
        r.token_hash === args.p_hash &&
        Number(r.download_count) < 5 &&
        Date.parse(String(r.expires_at)) > Date.now(),
    );
    const order = row && state.orders.find((o) => o.id === row.order_id);
    if (
      !row ||
      !order ||
      order.cancelled_at ||
      (order.refunded_amount != null &&
        order.refunded_amount >= (order.amount_total ?? 0))
    )
      return { data: [], error: null };
    row.download_count = Number(row.download_count) + 1;
    return { data: [{ ...row }], error: null };
  }
  if (name === "reserve_stripe_onboarding_account") {
    if (
      !state.stores.some(
        (s) => s.id === args.p_store_id && s.owner_user_id === args.p_owner_id,
      )
    )
      return { data: null, error: { code: "42501" } };
    let row = state.stripe_onboarding_accounts.find(
      (r) => r.store_id === args.p_store_id && r.livemode === args.p_livemode,
    );
    if (!row) {
      row = {
        id: randomUUID(),
        store_id: args.p_store_id,
        owner_user_id: args.p_owner_id,
        livemode: args.p_livemode,
        country: args.p_country,
        display_name: args.p_name,
        contact_email: args.p_email,
        account_id: null,
        created_at: new Date().toISOString(),
      };
      state.stripe_onboarding_accounts.push(row);
    }
    return { data: [{ ...row }], error: null };
  }
  if (name === "activate_oauth_link_connection") {
    const attempt = state.payment_oauth_attempts.find(
      (a) =>
        a.state_hash === args.p_attempt_hash &&
        a.store_id === args.p_store_id &&
        a.owner_user_id === args.p_owner_id &&
        a.livemode === args.p_livemode &&
        a.flow === "oauth" &&
        !a.consumed_at &&
        Date.parse(a.expires_at) > Date.now(),
    );
    if (!attempt) return { data: null, error: { code: "P0001" } };
    attempt.consumed_at = new Date().toISOString();
  }
  if (name === "activate_v2_payment_connection") {
    const attempt = state.payment_oauth_attempts.find(
      (a) =>
        a.state_hash === args.p_attempt_hash &&
        a.store_id === args.p_store_id &&
        a.owner_user_id === args.p_owner_id &&
        a.livemode === args.p_livemode &&
        a.flow === "accounts_v2" &&
        a.account_id === args.p_account_id &&
        !a.consumed_at &&
        Date.parse(a.expires_at) > Date.now(),
    );
    if (!attempt) return { data: null, error: { code: "P0001" } };
    attempt.consumed_at = new Date().toISOString();
  }
  if (name === "disconnect_stripe_connection") {
    if (
      !state.stores.some(
        (s) => s.id === args.p_store_id && s.owner_user_id === args.p_owner_id,
      )
    )
      return { data: null, error: { code: "42501" } };
    state.payment_oauth_attempts
      .filter(
        (a) =>
          a.store_id === args.p_store_id &&
          a.owner_user_id === args.p_owner_id &&
          a.livemode === args.p_livemode &&
          !a.consumed_at,
      )
      .forEach((a) => (a.consumed_at = new Date().toISOString()));
    state.payment_connections
      .filter(
        (c) =>
          c.store_id === args.p_store_id &&
          c.livemode === args.p_livemode &&
          c.is_current,
      )
      .forEach((c) =>
        Object.assign(c, {
          status: "disconnected",
          charges_enabled: false,
          payouts_enabled: false,
          updated_at: new Date().toISOString(),
        }),
      );
    return { data: true, error: null };
  }
  if (name === "provision_workspace") {
    const existing = state.stores.find(
      (s) => s.owner_user_id === args.p_user_id,
    );
    if (existing) return { data: existing.id, error: null };
    const row = {
      id: randomUUID(),
      owner_user_id: args.p_user_id as string,
      name: args.p_name as string,
      support_email: args.p_email as string,
      tagline: "",
      bio: "",
      website_url: null,
    };
    state.stores.push(row);
    return { data: row.id, error: null };
  }
  if (name === "claim_domain_registration") {
    const row = state.domain_purchases.find(
      (purchase) => purchase.id === args.p_id && purchase.status === "paid",
    );
    if (!row) return { data: [], error: null };
    row.status = "registering";
    row.updated_at = row.submitted_at = new Date().toISOString();
    return { data: [{ ...row }], error: null };
  }
  if (
    name === "consume_gift_download" ||
    name === "consume_workspace_gift_download"
  ) {
    const row = state.subscribers.find(
      (entry) =>
        entry.download_token_hash === args.p_token_hash &&
        Number(entry.download_count) < Number(args.p_max) &&
        Date.parse(String(entry.token_expires_at)) > Date.now(),
    );
    if (!row) return { data: [], error: null };
    row.download_count = Number(row.download_count) + 1;
    return {
      data: [{ gift_product_id: row.gift_product_id, store_id: row.store_id }],
      error: null,
    };
  }
  if (name === "switch_store_domain") {
    const theirs = state.store_domains.filter((row) => row.store_id === args.p_store_id && (row.storefront_id ?? null) === args.p_storefront_id && row.product_id === args.p_product_id);
    const to = theirs.find((row) => row.id === args.p_to);
    if (args.p_to !== null && to?.status !== "active") return { data: null, error: { code: "22023" } };
    for (const row of theirs) if ((row.role ?? "primary") === "primary" && row !== to) row.role = "previous";
    if (to) to.role = "primary";
    return { data: null, error: null };
  }
  if (name === "record_short_link_click") {
    const link = state.short_links.find((row) => row.id === args.p_link_id);
    if (link) {
      link.clicks = Number(link.clicks) + 1;
      link.last_clicked_at = new Date().toISOString();
    }
    state.short_link_clicks.push({
      id: state.short_link_clicks.length + 1,
      link_id: args.p_link_id,
      created_at: new Date().toISOString(),
      country: args.p_country,
      device: args.p_device,
      in_app: args.p_in_app,
    });
    return { data: null, error: null };
  }
  if (
    name === "activate_payment_connection" ||
    name === "activate_oauth_link_connection" ||
    name === "activate_v2_payment_connection"
  ) {
    if (
      !state.stores.some(
        (s) => s.id === args.p_store_id && s.owner_user_id === args.p_owner_id,
      )
    )
      return { data: null, error: { code: "42501" } };
    const existing = state.payment_connections.find(
      (c) =>
        c.external_account_id === args.p_account_id &&
        c.livemode === args.p_livemode,
    );
    if (existing && existing.store_id !== args.p_store_id)
      return { data: null, error: { code: "23505" } };
    state.payment_connections
      .filter(
        (c) => c.store_id === args.p_store_id && c.livemode === args.p_livemode,
      )
      .forEach((c) => (c.is_current = false));
    const connection = existing ?? {
      id: randomUUID(),
      store_id: args.p_store_id as string,
      provider: "stripe" as const,
      external_account_id: args.p_account_id as string,
      livemode: args.p_livemode as boolean,
      created_at: new Date().toISOString(),
    };
    Object.assign(connection, {
      integration:
        name === "activate_oauth_link_connection" ? "oauth_link" : "accounts_v2",
      is_current: true,
      status:
        args.p_charges_enabled && args.p_payouts_enabled
          ? "connected"
          : "restricted",
      charges_enabled: args.p_charges_enabled,
      payouts_enabled: args.p_payouts_enabled,
      country: args.p_country,
      requirements: args.p_requirements,
      updated_at: new Date().toISOString(),
    });
    if (!existing)
      state.payment_connections.push(connection as PaymentConnection);
    return { data: connection.id, error: null };
  }
  if (name === "consume_download" || name === "consume_workspace_download") {
    const order = state.orders.find(
      (order) =>
        order.download_token_hash === args.p_token_hash &&
        order.download_count < order.max_downloads &&
        Date.parse(order.token_expires_at ?? "") > Date.now(),
    );
    if (!order) return { data: [], error: null };
    order.download_count++;
    return {
      data: [
        {
          product_id: order.product_id,
          product_snapshot: order.product_snapshot,
          store_id: order.store_id,
        },
      ],
      error: null,
    };
  }
  if (name === "claim_delivery") {
    const order = state.orders.find(
      (order) =>
        order.stripe_session_id === args.p_session_id &&
        (args.p_force || order.email_status === "pending") &&
        (!order.delivery_locked_until ||
          Date.parse(order.delivery_locked_until) <= Date.now()),
    );
    if (!order) return { data: [], error: null };
    order.delivery_lock_id = args.p_lock_id as string;
    order.delivery_locked_until = new Date(Date.now() + 300_000).toISOString();
    return { data: [{ ...order }], error: null };
  }
  if (name === "save_shipping_profile") {
    // Mirrors supabase/migrations/20261113090000_store_editor.sql.
    let profile = state.shipping_profiles.find(
      (entry) => entry.id === args.p_profile_id,
    );
    if (profile && profile.store_id !== args.p_store_id)
      return { data: null, error: { code: "42501" } };
    const rates = args.p_rates as Row[];
    if (
      rates.some((rate) =>
        state.shipping_rates.some(
          (existing) =>
            existing.id === rate.id &&
            existing.profile_id !== args.p_profile_id,
        ),
      )
    )
      return { data: null, error: { code: "42501" } };
    if (!profile)
      state.shipping_profiles.push(
        (profile = {
          id: args.p_profile_id as string,
          store_id: args.p_store_id as string,
          name: "",
          created_at: new Date().toISOString(),
        }),
      );
    profile.name = args.p_name as string;
    state.shipping_rates = [
      ...state.shipping_rates.filter((rate) => rate.profile_id !== profile!.id),
      ...rates.map(
        (rate, position) =>
          ({
            ...rate,
            store_id: profile!.store_id,
            profile_id: profile!.id,
            position,
            created_at: new Date().toISOString(),
          }) as ShippingRate,
      ),
    ];
    return { data: profile.id, error: null };
  }
  if (name === "save_store_details") {
    const f = state.storefronts.find((f) => f.id === args.p_storefront_id && f.store_id === args.p_store_id && !f.deleted_at);
    if (!f || !sameDetail(f.selling_details ?? {}, args.p_seen)) return { data: null, error: { code: "PT409" } };
    const details = args.p_details as Row;
    f.selling_details = details;
    let changed = 0;
    for (const p of state.products as unknown as Row[]) {
      if (p.store_id !== args.p_store_id || p.storefront_id !== f.id || p.kind !== "physical" || p.deleted_at) continue;
      const own = (p.own_details ?? []) as string[];
      const policies = mergeDetails(p.policies as Row, (details.policies ?? {}) as Row, own, new Date().toISOString().slice(0, 10));
      const us = own.includes("shipping") ? (p.us_shipping ?? null) : (details.shipping ?? null);
      if (sameDetail(policies, p.policies) && us === (p.us_shipping ?? null)) continue;
      Object.assign(p, { policies, us_shipping: us, revision: Number(p.revision) + 1 });
      changed++;
    }
    return { data: changed, error: null };
  }
  if (name === "move_store_to_storefront") {
    const f = state.storefronts.find((f) => f.id === args.p_storefront_id && f.store_id === args.p_store_id && !f.deleted_at && f.site_draft);
    if (!f?.site_draft) return { data: null, error: { code: "PT404" } };
    const p = state.products.find((p) => p.id === args.p_product_id && p.store_id === args.p_store_id && !p.storefront_id && p.status === "draft" && !p.deleted_at);
    if (!p) return { data: null, error: { code: "PT409" } };
    p.storefront_id = f.id;
    p.revision++;
    followStoreDetails(p as unknown as Row, true);
    if (!f.site_draft.productIds.includes(p.id)) {
      f.site_draft = { ...f.site_draft, productIds: [...f.site_draft.productIds, p.id] };
      f.revision++;
      mirrorStorefront(f);
    }
    return { data: null, error: null };
  }
  if (name === "save_physical_store") {
    const product = state.products.find(
      (entry) =>
        entry.id === args.p_product_id &&
        entry.store_id === args.p_store_id &&
        entry.kind === "physical",
    );
    if (!product || product.revision !== args.p_revision)
      return { data: null, error: { code: "PT409" } };
    const fields = args.p_product as Row;
    if (
      state.products.some(
        (entry) =>
          entry !== product &&
          entry.store_id === product.store_id &&
          entry.slug === fields.slug,
      )
    )
      return { data: null, error: { code: "23505" } };
    const variants = args.p_variants as Row[];
    if (
      variants.some((variant) =>
        state.product_variants.some(
          (existing) =>
            existing.id === variant.id && existing.product_id !== product.id,
        ),
      )
    )
      return { data: null, error: { code: "42501" } };
    Object.assign(product, fields, {
      revision: product.revision + 1,
      updated_at: new Date().toISOString(),
    });
    followStoreDetails(product as unknown as Row, false);
    const now = new Date().toISOString();
    // Like the database: stock is written only where the owner changed it (sent differs from seen).
    const before = new Map(state.product_variants.map((variant) => [variant.id, variant.stock ?? null]));
    const kept = new Map(state.product_variants.map((variant) => [variant.id, variant]));
    state.product_variants = [
      ...state.product_variants.filter(
        (variant) => variant.product_id !== product.id,
      ),
      ...variants.map(
        ({ stock_seen, ...variant }, position) =>
          ({
            // Like the database: costs aren't part of this save, so a row keeps its own.
            ...kept.get(variant.id as string),
            ...variant,
            stock: before.has(variant.id as string) && (variant.stock ?? null) === (stock_seen ?? null) ? before.get(variant.id as string) : (variant.stock ?? null),
            store_id: product.store_id,
            product_id: product.id,
            position,
            created_at: now,
            updated_at: now,
          }) as ProductVariant,
      ),
    ];
    return { data: product.revision, error: null };
  }
  if (name === "save_email_automation") {
    const automation = state.email_automations.find((row) => row.id === args.p_automation_id && row.store_id === args.p_store_id);
    if (!automation) return { data: null, error: { code: "P0002", message: "Automation not found" } };
    automation.stop_on_purchase = args.p_stop_on_purchase;
    automation.updated_at = new Date().toISOString();
    state.email_automation_steps = [
      ...state.email_automation_steps.filter((row) => row.automation_id !== automation.id),
      ...(args.p_steps as Row[]).map((step, position) => ({ ...step, position, store_id: args.p_store_id, automation_id: automation.id })),
    ];
    for (const row of state.email_enrolments) if (row.automation_id === automation.id && row.status === "active") row.next_send_at = new Date().toISOString();
    return { data: null, error: null };
  }
  if (name === "claim_email_enrolments") {
    const now = new Date().toISOString();
    const claimed = state.email_enrolments.filter((row) => {
      const automation = state.email_automations.find((a) => a.id === row.automation_id && a.enabled);
      return automation && row.status === "active" && String(row.next_send_at) <= now && (!row.claimed_until || String(row.claimed_until) < now)
        && state.email_senders.some((s) => s.store_id === automation.store_id && (s.storefront_id ?? null) === (automation.storefront_id ?? null) && s.status === "verified")
        && state.workspace_apps.some((a) => a.store_id === automation.store_id && a.app_key === "email_automations");
    }).slice(0, Number(args.p_limit));
    claimed.forEach((row) => { row.claimed_until = new Date(Date.now() + Number(args.p_lease_seconds) * 1000).toISOString(); });
    return { data: claimed.map((row) => ({ ...row })), error: null };
  }
  // The rules of 20270106090000_email_series.sql, kept in step by hand; the SQL itself is tested on the preview database.
  const agreedSince = (id: unknown, shop: unknown): string | null => {
    const person = state.subscribers.find((s) => s.id === id);
    if (!person?.marketing_consent || person.unsubscribed_at || state.email_suppressions.some((x) => x.store_id === person.store_id && x.email === String(person.email).toLowerCase())) return null;
    if ((person.storefront_id ?? null) === (shop ?? null)) return String(person.consented_at ?? person.created_at);
    return (state.subscriber_storefronts.find((j) => j.subscriber_id === id && j.storefront_id === shop)?.confirmed_at as string | null | undefined) ?? null;
  };
  const shopOfOrder = (o: { store_id?: unknown; product_id?: unknown; cart_snapshot?: unknown }) => (o.cart_snapshot as { storefrontId?: string } | null)?.storefrontId ?? state.products.find((p) => p.id === o.product_id && p.store_id === o.store_id)?.storefront_id ?? null;
  if (name === "email_agreed_since") return { data: agreedSince(args.p_subscriber_id, args.p_storefront_id), error: null };
  if (name === "claim_marketing_email") {
    const answer = (result: string, again_at: string | null = null) => ({ data: [{ result, again_at }], error: null });
    const person = state.subscribers.find((s) => s.id === args.p_subscriber_id && s.store_id === args.p_store_id), shop = args.p_storefront_id ?? args.p_store_id;
    if (!person?.marketing_consent || person.unsubscribed_at || state.email_suppressions.some((x) => x.store_id === person.store_id && x.email === String(person.email).toLowerCase())
      || (args.p_step_id && !agreedSince(person.id, args.p_storefront_id))) return answer("unsubscribed");
    if (args.p_automation_id && !state.email_automations.some((a) => a.id === args.p_automation_id && a.enabled)) return answer("off");
    const theirs = state.email_sends.filter((e) => e.subscriber_id === person.id);
    if (theirs.some((e) => (args.p_campaign_id && e.campaign_id === args.p_campaign_id) || (args.p_step_id && e.step_id === args.p_step_id && (e.enrolment_id ?? null) === (args.p_enrolment_id ?? null)))) return answer("duplicate");
    const last = theirs.filter((e) => e.shop_id === shop && e.status !== "failed" && Date.parse(String(e.created_at)) > Date.now() - 86_400_000).map((e) => Date.parse(String(e.created_at)));
    if (last.length) return answer("today", new Date(Math.max(...last) + 86_400_000).toISOString());
    state.email_sends.push({ id: args.p_id, store_id: args.p_store_id, shop_id: shop, sender_id: args.p_sender_id, subscriber_id: person.id, automation_id: args.p_automation_id, step_id: args.p_step_id, enrolment_id: args.p_enrolment_id, campaign_id: args.p_campaign_id,
      status: "sending", message_id: null, file_product_id: args.p_file_product_id, file_token_hash: args.p_file_token_hash, file_downloads: 0, file_expires_at: args.p_file_expires_at, clicked_at: null, unsubscribed_at: null, created_at: new Date().toISOString() });
    return answer("ok");
  }
  const quiet = (storeId: unknown, shop: unknown, automationId: unknown, days: number) => state.subscribers.filter((s) => s.store_id === storeId).flatMap((s) => {
    const since = agreedSince(s.id, shop); if (!since) return [];
    const last = state.orders.filter((o) => o.store_id === storeId && o.email?.trim().toLowerCase() === s.email && shopOfOrder(o) === (shop ?? null)).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    const occurrence = last?.id ?? "signup", from = Math.max(Date.parse(since), last ? Date.parse(last.created_at) : 0);
    if (from >= Date.now() - days * 86_400_000 || state.email_enrolments.some((e) => e.subscriber_id === s.id && ((e.automation_id === automationId && (e.status === "active" || e.occurrence === occurrence))
      || (e.status === "active" && state.email_automations.some((a) => a.id === e.automation_id && a.enabled && (a.storefront_id ?? null) === (shop ?? null)))))) return [];
    return [{ subscriber_id: String(s.id), occurrence }];
  });
  if (name === "win_back_people") return { data: quiet(args.p_store_id, args.p_storefront_id, args.p_automation_id, Number(args.p_days)), error: null };
  if (name === "start_email_series") {
    const enrol = (a: Row, subscriber_id: string, occurrence: string) => state.email_enrolments.push({ id: `enrolment-${state.email_enrolments.length + 1}`, store_id: a.store_id, automation_id: a.id, subscriber_id, occurrence, status: "active", stop_reason: null, next_send_at: new Date().toISOString(), claimed_until: null, created_at: new Date().toISOString() });
    const ago = (at: unknown) => (at ? (Date.now() - Date.parse(String(at))) / 86_400_000 : Infinity);
    for (const a of state.email_automations.filter((x) => x.enabled)) {
      if (a.trigger === "win_back") quiet(a.store_id, a.storefront_id, a.id, Number(a.quiet_days ?? 60)).forEach((p) => enrol(a, p.subscriber_id, p.occurrence));
      if (a.trigger === "purchase") for (const o of [...state.orders].sort((x, y) => y.created_at.localeCompare(x.created_at))) {
        const person = state.subscribers.find((s) => s.store_id === o.store_id && s.email === o.email?.trim().toLowerCase());
        const arrived = (o.kind ?? "digital") === "digital" ? ago(o.created_at) < 7 : o.delivered_at ? ago(o.delivered_at) < 14 : ago(o.shipped_at) >= 12 && ago(o.shipped_at) <= 26;
        if (!person || o.store_id !== a.store_id || o.created_at < String(a.enabled_at) || o.cancelled_at || o.refunded_amount || !arrived || shopOfOrder(o) !== (a.storefront_id ?? null) || !agreedSince(person.id, a.storefront_id)
          || state.email_enrolments.some((e) => e.automation_id === a.id && e.subscriber_id === person.id && (e.status === "active" || ago(e.created_at) < 30 || e.occurrence === o.id))) continue;
        enrol(a, String(person.id), o.id);
      }
    }
    return { data: 0, error: null };
  }
  if (name === "email_series_results") {
    const rows = new Map<string, Row>();
    for (const e of state.email_sends.filter((x) => x.store_id === args.p_store_id && x.automation_id && x.status !== "failed")) {
      const key = `${e.automation_id}:${e.step_id}`, row = rows.get(key) ?? { automation_id: e.automation_id, step_id: e.step_id, sent: 0, clicked: 0, unsubscribed: 0, orders: 0, revenue: {} };
      row.sent = Number(row.sent) + 1; row.clicked = Number(row.clicked) + (e.clicked_at ? 1 : 0); row.unsubscribed = Number(row.unsubscribed) + (e.unsubscribed_at ? 1 : 0);
      rows.set(key, row);
    }
    return { data: [...rows.values()], error: null };
  }
  if (name === "consume_email_file") {
    const row = state.email_sends.find((s) => s.file_token_hash === args.p_token_hash && Number(s.file_downloads ?? 0) < Number(args.p_max) && Date.parse(String(s.file_expires_at)) > Date.now());
    if (!row) return { data: [], error: null };
    row.file_downloads = Number(row.file_downloads ?? 0) + 1;
    return { data: [{ store_id: row.store_id, product_id: row.file_product_id }], error: null };
  }
  throw new Error(`Unexpected RPC: ${name}`);
});
export const signUp = vi.fn();
export const resend = vi.fn();
export const resetPassword = vi.fn();
export const setSession = vi.fn();
export const updateUser = vi.fn();
export const getUser = vi.fn();
export const signIn = vi.fn();
export const signOut = vi.fn();
export const refreshSession = vi.fn();
export const supabase = {
  from: vi.fn((table: string) => new Query(table)),
  rpc,
  storage: {
    from: vi.fn(() => ({
      createSignedUrl: signUrl,
      createSignedUploadUrl: signedUpload,
      info: storageInfo,
      upload,
      download: storageDownload,
      exists: storageExists,
      list: storageList,
      remove: storageRemove,
      copy: storageCopy,
    })),
  },
  auth: {
    signUp,
    resend,
    resetPasswordForEmail: resetPassword,
    setSession,
    updateUser,
    getUser,
    signInWithPassword: signIn,
    signOut,
    refreshSession,
    admin: { getUserById: vi.fn(async (id: string) => ({ data: { user: id === OWNER_ID ? { id, email: "owner@example.com" } : null }, error: null })) },
  },
};
export const sendEmail = vi.fn();
export const sendBatch = vi.fn();
export const constructEvent = vi.fn();
export const productsRetrieve = vi.fn();
export const productsCreate = vi.fn();
export const productsUpdate = vi.fn();
export const pricesRetrieve = vi.fn();
export const pricesCreate = vi.fn();
export const sessionsCreate = vi.fn();
export const couponsCreate = vi.fn();
export const promotionCodesCreate = vi.fn();
export const promotionCodesUpdate = vi.fn();
export const promotionCodesRetrieve = vi.fn();
const stripePromotions = new Map<string, Row>();
export const sessionsRetrieve = vi.fn();
export const billingCustomersCreate=vi.fn();
export const billingSubscriptionsRetrieve=vi.fn();
export const billingPortalCreate=vi.fn();
export const billingChargesRetrieve=vi.fn();
export const billingSessionsExpire=vi.fn();
export const sessionsListLineItems = vi.fn();
export const shippingRatesRetrieve = vi.fn();
/** Stripe Tax settings; pending (not set up) unless a test turns it on. */
export const taxSettingsRetrieve = vi.fn();
export const taxSettingsUpdate = vi.fn();
/** Stripe Tax registrations on whatever account is asked; tests read and seed this list. */
export const stripeTaxRegistrations: Row[] = [];
export const taxRegistrationsCreate = vi.fn();
export const taxRegistrationsUpdate = vi.fn();
export const taxRegistrationsList = vi.fn();
function listResult(rows: Row[]) {
  const page = { object: "list", data: rows, has_more: false };
  return Object.assign(Promise.resolve(page), {
    async *[Symbol.asyncIterator]() { for (const row of rows) yield row; },
  });
}
export const refundsCreate = vi.fn();
export const refundsRetrieve = vi.fn();
export const refundsList = vi.fn();
export const intentsRetrieve = vi.fn();
export const intentsCapture = vi.fn();
export const intentsCancel = vi.fn();
export const accountsV2Create = vi.fn();
export const accountsV2Retrieve = vi.fn();
export const accountLinksCreate = vi.fn();
export const parseEventNotification = vi.fn();
export function v2Account(overrides: Row = {}): Row {
  const id = String(overrides.id ?? "acct_seller");
  const provision = state.stripe_onboarding_accounts.find(
    (p) => p.account_id === id,
  );
  const storeId =
    provision?.store_id ??
    state.payment_connections.find((c) => c.external_account_id === id)
      ?.store_id ??
    STORE_ID;
  return {
    id,
    object: "v2.core.account",
    livemode: false,
    closed: false,
    dashboard: "full",
    identity: { country: "gb" },
    defaults: {
      responsibilities: {
        fees_collector: "stripe",
        losses_collector: "stripe",
        requirements_collector: "stripe",
      },
    },
    configuration: {
      merchant: {
        capabilities: {
          card_payments: { status: "active" },
          stripe_balance: { payouts: { status: "active" } },
        },
      },
    },
    requirements: { entries: [] },
    metadata: {
      app: "veilcode-store",
      store_id: storeId,
      owner_user_id: provision?.owner_user_id ?? OWNER_ID,
      provision_id: provision?.id,
    },
    ...overrides,
  };
}
export const accountsRetrieve = vi.fn();
export const oauthToken = vi.fn();
export const oauthDeauthorize = vi.fn();
export const oauthAuthorizeUrl = vi.fn();
export function resetFakes() {
  state.signup_events = [];
  resend.mockReset().mockResolvedValue({ data: {}, error: null });
  billingCustomersCreate.mockReset().mockResolvedValue({id:'cus_workspace'});
  billingSubscriptionsRetrieve.mockReset();billingPortalCreate.mockReset().mockResolvedValue({url:'https://billing.stripe.com/p/session_qa'});
  billingChargesRetrieve.mockReset();billingSessionsExpire.mockReset().mockResolvedValue({status:'expired'});
  state.billing_config=[false,true].map(livemode=>({livemode,enabled:false,prices:{},portal_configuration:null,grow_portal_configuration:null,founder_coupon:null,automatic_tax:false}));
  state.workspace_billing=[];state.billing_checkouts=[];state.billing_founders=[];state.billing_events=[];
  state.platform_features = featureDefaults();
  state.platform_feature_audit = [];
  state.storefronts = [];
  state.storefront_preview_links = [];
  state.cart_downloads = [];
  state.stripe_onboarding_accounts = [];
  state.v2Accounts.clear();
  state.domain_purchases = [];
  state.platform_settings = [];
  state.integration_alerts = [];
  state.paymentIntents.clear();
  state.store_domains = [];
  state.orders = [];
  state.products = [];
  state.checkouts = [];
  state.payment_connections = [];
  state.payment_oauth_attempts = [];
  state.product_payment_refs = [];
  state.product_variants = [];
  state.shipping_rates = [];
  state.shipping_profiles = [];
  state.research_products = [];
  state.integration_tokens = [];
  state.mcp_clients = [];
  state.mcp_connections = [];
  state.mcp_secrets = [];
  state.mcp_activity = [];
  state.mcp_uploads = [];
  state.short_links = [];
  state.short_link_clicks = [];
  state.discount_codes = [];
  state.sales = [];
  state.subscribers = [];
  state.subscriber_storefronts = [];
  state.reviews = [];
  state.email_campaigns = [];
  state.popup_campaigns = []; state.pinterest_pins = [];
  state.email_campaign_sends = [];
  state.email_senders = [];
  state.email_automations = [];
  state.email_automation_steps = [];
  state.email_enrolments = [];
  state.email_sends = [];
  state.email_suppressions = [];
  state.affiliates = [];
  state.gift_cards = [];
  state.gift_card_redemptions = [];
  state.workspace_apps = [];
  state.printful_connections = [];
  state.cj_connections = [];
  state.checklist_ticks = [];
  state.search_console_sites = [];
  state.pinterest_storefronts = [];
  state.printful_mockup_jobs = [];
  state.printful_products = [];
  state.pinterest_connections = [];
  state.google_merchant_connections = [];
  state.google_merchant_storefronts = [];
  state.rate_limits = [];
  state.saved_sections = [];
  state.stock_alerts = [];
  state.store_visits = [];
  state.visitCalls = [];
  state.rateLimitHits = new Map();
  sendBatch.mockReset().mockResolvedValue({ data: { data: [] }, error: null });
  couponsCreate.mockReset().mockImplementation(async (input: Row) => ({
    id: `coupon_${randomUUID().slice(0, 8)}`,
    ...input,
  }));
  stripePromotions.clear();
  promotionCodesCreate.mockReset().mockImplementation(async (input: Row) => {
    const row: Row = { id: `promo_${randomUUID().slice(0, 8)}`, active: true, ...input };
    stripePromotions.set(String(row.id), row);
    return row;
  });
  promotionCodesUpdate.mockReset().mockImplementation(async (id: string, input: Row) => {
    const row = { ...stripePromotions.get(id), id, ...input };
    stripePromotions.set(id, row);
    return row;
  });
  promotionCodesRetrieve.mockReset().mockImplementation(async (id: string) => ({ ...stripePromotions.get(id) }));
  taxSettingsRetrieve.mockReset().mockResolvedValue({ status: "pending", status_details: { pending: { missing_fields: ["head_office"] } }, defaults: { tax_behavior: null } });
  taxSettingsUpdate.mockReset().mockImplementation(async () => ({ status: "active" }));
  stripeTaxRegistrations.length = 0;
  taxRegistrationsList.mockReset().mockImplementation(() => listResult([...stripeTaxRegistrations]));
  taxRegistrationsCreate.mockReset().mockImplementation(async (params: Row) => {
    const row = { id: "taxreg_" + (stripeTaxRegistrations.length + 1), object: "tax.registration", country: params.country, country_options: params.country_options, active_from: 1_797_000_000, expires_at: null, status: "active" };
    stripeTaxRegistrations.push(row);
    return row;
  });
  taxRegistrationsUpdate.mockReset().mockImplementation(async (id: string, params: Row) => {
    const row = stripeTaxRegistrations.find((r) => r.id === id);
    if (row && params.expires_at === "now") Object.assign(row, { expires_at: 1_797_000_100, status: "expired" });
    return row;
  });
  shippingRatesRetrieve.mockReset().mockImplementation(async (id: string) => {
    const rate = state.stripeShippingRates.get(id);
    if (!rate) throw { code: "resource_missing" };
    return { ...rate };
  });
  state.stripeShippingRates.clear();
  refundsCreate.mockReset().mockImplementation(async (input: Row) => ({
    id: "re_test_1",
    amount: input.amount ?? 10795,
    payment_intent: input.payment_intent,
    status: "succeeded",
  }));
  refundsRetrieve.mockReset();
  refundsList.mockReset().mockResolvedValue({ data: [] });
  const intent = (id: string) => {
    const row = state.paymentIntents.get(id);
    if (!row) throw Object.assign(new Error("No such payment_intent"), { type: "StripeInvalidRequestError", code: "resource_missing", statusCode: 404 });
    return row;
  };
  intentsRetrieve.mockReset().mockImplementation(async (id: string) => ({ ...intent(id) }));
  intentsCapture.mockReset().mockImplementation(async (id: string) => ({ ...Object.assign(intent(id), { status: "succeeded", amount_received: intent(id).amount }) }));
  intentsCancel.mockReset().mockImplementation(async (id: string) => ({ ...Object.assign(intent(id), { status: "canceled" }) }));
  state.stores = [
    {
      id: STORE_ID,
      owner_user_id: OWNER_ID,
      name: "PodStore",
      site_revision: 0,
      site_draft: null,
      site_published: null,
      site_mode: null,
      tagline: "Good systems. Better work.",
      bio: "Practical studio tools.",
      support_email: "support@veilcode.studio",
      website_url: "https://veilcode.studio",
    },
  ];
  state.dbError = false;
  state.insertError = null;
  state.markSentError = false;
  state.stripeProducts.clear();
  state.stripePrices.clear();
  state.sessions.clear();
  sendEmail
    .mockReset()
    .mockResolvedValue({ data: { id: "email_1" }, error: null });
  signUrl.mockReset().mockResolvedValue({
    data: {
      signedUrl: "https://example.supabase.co/private-file?signature=example",
    },
    error: null,
  });
  upload
    .mockReset()
    .mockResolvedValue({ data: { path: "uploaded" }, error: null });
  storageDownload
    .mockReset()
    .mockResolvedValue({ data: new Blob(["image"]), error: null });
  storageExists.mockReset().mockResolvedValue({ data: true, error: null });
  signedUpload.mockReset().mockImplementation(async (path: string) => ({
    data: {
      path,
      signedUrl:
        "https://example.supabase.co/storage/v1/object/upload/sign/example?token=fixture",
      token: "fixture",
    },
    error: null,
  }));
  storageInfo.mockReset().mockResolvedValue({
    data: { size: 5, contentType: "application/pdf" },
    error: null,
  });
  storageList.mockReset().mockResolvedValue({ data: [], error: null });
  storageRemove.mockReset().mockResolvedValue({ data: [], error: null });
  storageCopy
    .mockReset()
    .mockImplementation(async (_from: string, to: string) => ({
      data: { path: to },
      error: null,
    }));
  constructEvent
    .mockReset()
    .mockImplementation((body: string) => JSON.parse(body));
  const scoped = (id: string, options?: { stripeAccount?: string }) =>
    options?.stripeAccount ? `${options.stripeAccount}:${id}` : id;
  productsRetrieve
    .mockReset()
    .mockImplementation(
      async (
        id: string,
        _params?: unknown,
        options?: { stripeAccount?: string },
      ) => {
        const product = state.stripeProducts.get(scoped(id, options));
        if (!product) throw { code: "resource_missing" };
        return { ...product };
      },
    );
  productsCreate
    .mockReset()
    .mockImplementation(
      async (input: Row, options?: { stripeAccount?: string }) => {
        const product = { livemode: false, ...input };
        state.stripeProducts.set(scoped(input.id as string, options), product);
        return { ...product };
      },
    );
  productsUpdate
    .mockReset()
    .mockImplementation(
      async (id: string, input: Row, options?: { stripeAccount?: string }) => {
        const product = {
          ...state.stripeProducts.get(scoped(id, options)),
          ...input,
        };
        state.stripeProducts.set(scoped(id, options), product);
        return { ...product };
      },
    );
  pricesRetrieve
    .mockReset()
    .mockImplementation(
      async (
        id: string,
        _params?: unknown,
        options?: { stripeAccount?: string },
      ) => ({ ...state.stripePrices.get(scoped(id, options)) }),
    );
  pricesCreate
    .mockReset()
    .mockImplementation(
      async (input: Row, options?: { stripeAccount?: string }) => {
        const price = {
          id: `price_${state.stripePrices.size}`,
          active: true,
          type: "one_time",
          livemode: false,
          ...input,
        };
        state.stripePrices.set(scoped(price.id, options), price);
        return { ...price };
      },
    );
  sessionsCreate
    .mockReset()
    .mockImplementation(
      async (input: Row, options?: { idempotencyKey?: string }) => {
        const existing = [...state.sessions.values()].find(
          (session) =>
            options?.idempotencyKey && session._key === options.idempotencyKey,
        );
        if (existing) return existing;
        const session = {
          id: `cs_test_${state.sessions.size}`,
          url: "https://checkout.stripe.com/c/pay/test",
          status: "open",
          _key: options?.idempotencyKey,
          ...input,
        };
        state.sessions.set(session.id, session);
        return session;
      },
    );
  sessionsListLineItems.mockReset().mockImplementation(async (id: string) => {
    const session = state.sessions.get(id);
    const lines = session?.line_items;
    return {
      has_more: false,
      data: Array.isArray(lines)
        ? lines.map((l: Row) => {
            const price = l.price_data as Row;
            return {
              quantity: l.quantity,
              currency: price.currency,
              price: {
                unit_amount: price.unit_amount,
                product: price.product_data,
              },
            };
          })
        : [],
    };
  });
  sessionsRetrieve
    .mockReset()
    .mockImplementation(async (id: string) => ({ ...state.sessions.get(id) }));
  accountsV2Create
    .mockReset()
    .mockImplementation(
      async (input: Row, options: { idempotencyKey: string }) => {
        let account = state.v2Accounts.get(options.idempotencyKey);
        if (!account) {
          account = v2Account({
            id: `acct_created${state.v2Accounts.size}`,
            ...input,
            defaults: {
              responsibilities: {
                fees_collector: "stripe",
                losses_collector: "stripe",
                requirements_collector: "stripe",
              },
            },
            configuration: {
              merchant: {
                capabilities: {
                  card_payments: { status: "active" },
                  stripe_balance: { payouts: { status: "active" } },
                },
              },
            },
          });
          state.v2Accounts.set(options.idempotencyKey, account);
        }
        return structuredClone(account);
      },
    );
  accountsV2Retrieve
    .mockReset()
    .mockImplementation(async (id: string) =>
      structuredClone(
        [...state.v2Accounts.values()].find((a) => a.id === id) ??
          v2Account({ id }),
      ),
    );
  accountLinksCreate.mockReset().mockImplementation(async (input: Row) => ({
    ...input,
    livemode: false,
    url: "https://connect.stripe.com/setup/single-use-test",
  }));
  parseEventNotification
    .mockReset()
    .mockImplementation((body: string) => JSON.parse(body));
  accountsRetrieve.mockReset().mockImplementation(async (id: string) => ({
    id,
    type: "standard",
    country: "GB",
    charges_enabled: true,
    payouts_enabled: true,
    capabilities: { card_payments: "active" },
    requirements: { currently_due: [] },
  }));
  oauthToken.mockReset().mockResolvedValue({
    stripe_user_id: "acct_seller",
    scope: "read_write",
    livemode: false,
  });
  oauthDeauthorize
    .mockReset()
    .mockResolvedValue({ stripe_user_id: "acct_seller" });
  oauthAuthorizeUrl
    .mockReset()
    .mockImplementation(
      (params: Record<string, string>) =>
        `https://connect.stripe.com/oauth/authorize?${new URLSearchParams(params)}`,
    );
  signUp
    .mockReset()
    .mockResolvedValue({ data: { user: null, session: null }, error: null });
  resetPassword.mockReset().mockResolvedValue({ data: {}, error: null });
  setSession.mockReset().mockResolvedValue({
    data: { user: null, session: null },
    error: { message: "Invalid session" },
  });
  updateUser.mockReset().mockResolvedValue({ data: {}, error: null });
  getUser.mockReset().mockResolvedValue({
    data: { user: { id: OWNER_ID, email: "owner@example.com" } },
    error: null,
  });
  signIn.mockReset().mockResolvedValue({
    data: {
      user: { id: OWNER_ID },
      session: {
        access_token: "owner-token",
        refresh_token: "owner-refresh",
        expires_in: 3600,
      },
    },
    error: null,
  });
  refreshSession.mockReset();
  signOut.mockReset().mockResolvedValue({ error: null });
}

const PHYSICAL_ID = "glow-lamp";
export const PHYSICAL_PREFIX = `${STORE_ID}/${PHYSICAL_ID}/`;
export function seedPhysicalStore(overrides: Partial<CatalogProduct> = {}) {
  const product = seedProduct({
    id: PHYSICAL_ID,
    slug: "glow",
    name: "Glow Lamp",
    kind: "physical",
    theme: "bold-dark",
    price_amount: null,
    stripe_price_id: null,
    stripe_product_id: null,
    storage_path: null,
    download_filename: null,
    shipping_profile_id: "profile-1",
    brand: { name: "Lumora Co.", supportEmail: "help@lumora.example" },
    page: {
      version: 1,
      sections: [
        {
          id: "hero",
          type: "hero",
          data: {
            headline: "Glow",
            media: [
              {
                path: `${PHYSICAL_PREFIX}media/a.webp`,
                kind: "image",
                alt: "Lamp",
              },
            ],
          },
        },
      ],
    },
    policies: {
      version: 1,
      sellerName: "Lumora Co. Ltd",
      sellerAddress: "",
      processingDays: { min: 1, max: 3 },
      returnWindowDays: 30,
      returnShippingPaidBy: "customer",
      refundDays: 5,
      lostParcelDays: 14,
      responseTime: "",
      governingLaw: "the State of Delaware, USA",
      extra: {},
      updatedAt: "2026-11-12",
    },
    ...overrides,
  });
  const now = new Date().toISOString();
  const variant = (
    id: string,
    position: number,
    color: string,
    price: number,
  ): ProductVariant => ({
    id,
    store_id: STORE_ID,
    product_id: product.id,
    position,
    options: { Color: color },
    sku: `GLW-${color}`,
    price_amount: price,
    compare_at_amount: null,
    image_path: `${PHYSICAL_PREFIX}media/${color.toLowerCase()}.webp`,
    active: true,
    supplier_url: "https://supplier.example/item/1",
    supplier_sku: `SUP-${color}`,
    created_at: now,
    updated_at: now,
  });
  state.product_variants.push(
    variant("0b5e3c3e-6f4a-4f63-9a3c-1f0d3a1e2b01", 0, "Black", 4900),
    variant("0b5e3c3e-6f4a-4f63-9a3c-1f0d3a1e2b02", 1, "White", 5400),
  );
  const rate = (
    id: string,
    position: number,
    name: string,
    amount: number,
    min: number,
    max: number,
  ): ShippingRate => ({
    id,
    store_id: STORE_ID,
    profile_id: "profile-1",
    market: "US",
    name,
    amount,
    currency: "usd",
    min_days: min,
    max_days: max,
    position,
    active: true,
    created_at: now,
  });
  state.shipping_rates.push(
    rate("rate-free", 0, "Free tracked shipping", 0, 7, 12),
    rate("rate-express", 1, "Express", 995, 4, 6),
  );
  return {
    product,
    variants: state.product_variants,
    rates: state.shipping_rates,
  };
}

/** A paid physical order as the webhook records it. */
export function seedPhysicalOrder(overrides: Partial<Order> = {}) {
  return seedOrder({
    stripe_session_id: `cs_test_physical_${state.orders.length}`,
    product_id: "glow-lamp",
    kind: "physical",
    download_token_hash: null,
    token_expires_at: null,
    email_status: "sent",
    amount_total: 10795,
    currency: "usd",
    customer_name: "Ada Lovelace",
    fulfillment_status: "needs_ordering",
    supplier_order_ref: null,
    tracking_number: null,
    tracking_carrier: null,
    tracking_url: null,
    ordered_at: null,
    shipped_at: null,
    delivered_at: null,
    tracking_email_sent_at: null,
    shipping_address: {
      name: "Ada Lovelace",
      line1: "1 Main St",
      line2: null,
      city: "Austin",
      state: "TX",
      postal_code: "73301",
      country: "US",
      phone: "+15555550100",
    },
    physical_snapshot: {
      brand: { name: "Lumora Co.", supportEmail: "help@lumora.example" },
      currency: "usd",
      items: [
        {
          productId: "glow-lamp",
          variantId: "v1",
          name: "Glow Lamp",
          variantLabel: "Black",
          sku: "GLW-Black",
          unitAmount: 4900,
          quantity: 2,
          imagePath: null,
          supplierUrl: "https://supplier.example/item/1",
          supplierSku: "SUP-Black",
        },
      ],
      shippingOptions: [],
      shipping: { name: "Express", amount: 995, minDays: 4, maxDays: 6 },
    },
    ...overrides,
  });
}
