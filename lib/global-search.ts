import "server-only";
import { getSupabase } from "./supabase";
import { installedApps } from "./workspace-apps";
import { cleanQuery, MIN_QUERY, type SearchGroup, type SearchHit } from "./global-search-shared";

const PER_GROUP = 5;

type Row = Record<string, unknown>;
const text = (value: unknown) => (typeof value === "string" ? value : "");
const money = (cents: unknown, currency: unknown) => {
  const amount = Number(cents);
  if (!Number.isFinite(amount)) return "";
  try { return new Intl.NumberFormat("en-US", { style: "currency", currency: text(currency).toUpperCase() || "USD" }).format(amount / 100); }
  catch { return `${(amount / 100).toFixed(2)}`; }
};
const day = (value: unknown) => (text(value) ? new Date(text(value)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "");
const join = (...parts: unknown[]) => parts.map(text).filter(Boolean).join(" · ");

/** A PostgREST `or()` filter: any of these columns contains the text. The text was cleaned of separators by cleanQuery. */
const anyOf = (columns: string[], q: string) => columns.map((column) => `${column}.ilike.%${q}%`).join(",");

type Source = { group: SearchGroup; run: (storeId: string, q: string) => Promise<SearchHit[]> };

async function table(name: string, columns: string, storeId: string, q: string, searchIn: string[], shape: (row: Row) => SearchHit | null, narrow?: (query: ReturnType<typeof base>) => ReturnType<typeof base>) {
  const query = narrow ? narrow(base(name, columns, storeId)) : base(name, columns, storeId);
  const { data, error } = await query.or(anyOf(searchIn, q)).limit(PER_GROUP);
  if (error) throw new Error(`search ${name}: ${error.message}`);
  return ((data ?? []) as unknown as Row[]).map(shape).filter((hit): hit is SearchHit => !!hit);
}
function base(name: string, columns: string, storeId: string) {
  return getSupabase().from(name as "orders").select(columns).eq("store_id", storeId).order("created_at", { ascending: false });
}

const SOURCES: Source[] = [
  { group: "products", run: (storeId, q) => table("products", "id,name,slug,tagline,status,kind,price_amount,currency", storeId, q, ["name", "slug", "tagline"],
      (row) => ({ id: `product:${text(row.id)}`, group: "products", title: text(row.name) || "Untitled", href: `/admin/products/${text(row.id)}`,
        subtitle: join(row.kind === "physical" ? "Physical store" : "Digital product", row.price_amount != null ? money(row.price_amount, row.currency) : ""), badge: text(row.status) || undefined }),
      (query) => query.is("deleted_at", null)) },
  { group: "orders", run: (storeId, q) => table("orders", "id,email,customer_name,amount_total,currency,created_at,kind,tracking_number,discount_code,fulfillment_status,product_snapshot,physical_snapshot", storeId, q,
      ["email", "customer_name", "tracking_number", "discount_code"],
      (row) => {
        const item = (row.physical_snapshot ?? row.product_snapshot) as Row | null;
        const physical = row.kind === "physical";
        return { id: `order:${text(row.id)}`, group: "orders", title: text(row.customer_name) || text(row.email) || "Order",
          subtitle: join(text(row.customer_name) ? row.email : "", text(item?.name), money(row.amount_total, row.currency), day(row.created_at)),
          // The exact order: the Orders page narrows to it and opens its details; Fulfilment scrolls to its card.
          href: physical ? `/admin/fulfillment?status=${text(row.fulfillment_status) || "needs_ordering"}#order-${text(row.id)}` : `/admin/orders?order=${text(row.id)}`, badge: physical ? text(row.fulfillment_status) || undefined : undefined };
      }) },
  { group: "discounts", run: (storeId, q) => table("discount_codes", "id,code,label,percent_off,amount_off,currency,active", storeId, q, ["code", "label"],
      (row) => ({ id: `discount:${text(row.id)}`, group: "discounts", title: text(row.code), href: "/admin/discounts",
        subtitle: join(row.percent_off ? `${row.percent_off}% off` : money(row.amount_off, row.currency) + " off", row.label), badge: row.active === false ? "Off" : "Active" })) },
  { group: "subscribers", run: (storeId, q) => table("subscribers", "id,email,source,unsubscribed_at,created_at", storeId, q, ["email"],
      (row) => ({ id: `subscriber:${text(row.id)}`, group: "subscribers", title: text(row.email), href: "/admin/subscribers",
        subtitle: join(text(row.source), `Joined ${day(row.created_at)}`), badge: row.unsubscribed_at ? "Unsubscribed" : undefined })) },
  { group: "campaigns", run: (storeId, q) => table("email_campaigns", "id,subject,status,sent_count,created_at", storeId, q, ["subject"],
      (row) => ({ id: `campaign:${text(row.id)}`, group: "campaigns", title: text(row.subject) || "Untitled campaign", href: "/admin/campaigns",
        subtitle: join(row.sent_count ? `Sent to ${row.sent_count}` : "", day(row.created_at)), badge: text(row.status) || undefined })) },
  { group: "links", run: (storeId, q) => table("short_links", "id,slug,label,source,clicks,active", storeId, q, ["slug", "label", "source"],
      (row) => ({ id: `link:${text(row.id)}`, group: "links", title: text(row.label) || `/${text(row.slug)}`, href: "/admin/links",
        subtitle: join(`/${text(row.slug)}`, text(row.source), `${Number(row.clicks) || 0} clicks`), badge: row.active === false ? "Off" : undefined })) },
  { group: "reviews", run: (storeId, q) => table("reviews", "id,title,body,display_name,rating,status,created_at", storeId, q, ["title", "display_name", "body"],
      (row) => ({ id: `review:${text(row.id)}`, group: "reviews", title: text(row.title) || text(row.body).slice(0, 60) || "Review", href: "/admin/reviews",
        subtitle: join(text(row.display_name), `${Number(row.rating) || 0}★`, day(row.created_at)), badge: text(row.status) || undefined })) },
  { group: "research", run: (storeId, q) => table("research_products", "id,title,stage,notes", storeId, q, ["title", "notes"],
      (row) => ({ id: `research:${text(row.id)}`, group: "research", title: text(row.title) || "Idea", href: "/admin/research", subtitle: text(row.stage) || undefined })) },
];

/** Needs an installed app before its records are worth showing. */
const APP_SOURCES: { app: "affiliates" | "gift_cards"; source: Source }[] = [
  { app: "affiliates", source: { group: "affiliates", run: (storeId, q) => table("affiliates", "id,code,name,email,clicks,active", storeId, q, ["code", "name", "email"],
      (row) => ({ id: `affiliate:${text(row.id)}`, group: "affiliates", title: text(row.name) || text(row.code), href: "/admin/affiliates",
        subtitle: join(text(row.code), text(row.email), `${Number(row.clicks) || 0} clicks`), badge: row.active === false ? "Off" : undefined })) } },
  { app: "gift_cards", source: { group: "gift-cards", run: (storeId, q) => table("gift_cards", "id,code,recipient_name,recipient_email,buyer_email,balance,currency,status", storeId, q,
      ["code", "recipient_name", "recipient_email", "buyer_email"],
      (row) => ({ id: `gift:${text(row.id)}`, group: "gift-cards", title: text(row.code), href: "/admin/gift-cards",
        subtitle: join(text(row.recipient_name) || text(row.recipient_email), `${money(row.balance, row.currency)} left`), badge: text(row.status) || undefined })) } },
];

/** Storefront names live inside the site JSON, so they're matched here: a workspace has a handful of storefronts. */
async function storefrontHits(storeId: string, q: string): Promise<SearchHit[]> {
  const { data, error } = await getSupabase().from("storefronts")
    .select("id,published_at,pub_name:site_published->>name,draft_name:site_draft->>name").eq("store_id", storeId).is("deleted_at", null).limit(200);
  if (error) throw new Error(`search storefronts: ${error.message}`);
  const needle = q.toLowerCase();
  return ((data ?? []) as unknown as Row[])
    .map((row) => {
      const published = (row.pub_name ?? (row.site_published as Row | null)?.name) as unknown;
      const name = text(published) || text(row.draft_name ?? (row.site_draft as Row | null)?.name);
      return { row, name, live: !!row.published_at };
    })
    .filter((entry) => entry.name.toLowerCase().includes(needle))
    .slice(0, PER_GROUP)
    .map(({ row, name, live }) => ({ id: `storefront:${text(row.id)}`, group: "storefronts" as const, title: name, href: `/admin/site/${text(row.id)}`, subtitle: "Storefront", badge: live ? "Live" : "Draft" }));
}

/** Everything in one workspace that matches, most useful groups first. One failing source never hides the others. */
export async function searchWorkspace(storeId: string, raw: unknown): Promise<SearchHit[]> {
  const q = cleanQuery(raw);
  if (q.length < MIN_QUERY) return [];
  const apps = await installedApps(storeId).catch(() => [] as string[]);
  const sources = [...SOURCES, ...APP_SOURCES.filter((entry) => apps.includes(entry.app)).map((entry) => entry.source)];
  const settled = await Promise.allSettled([
    ...sources.map((source) => source.run(storeId, q)),
    storefrontHits(storeId, q),
  ]);
  const hits: SearchHit[] = [];
  for (const result of settled) {
    if (result.status === "fulfilled") hits.push(...result.value);
    else console.error("Workspace search source failed", result.reason instanceof Error ? result.reason.message.slice(0, 200) : "");
  }
  return hits;
}
