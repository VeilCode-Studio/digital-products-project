import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  Settings,
  Truck,
  BellRing,
} from "lucide-react";
import type { CatalogProduct } from "@/lib/catalog.types";
import type { overviewOrders } from "@/lib/dashboard";
import { WorkspaceFilter } from "./workspace-filter";
import { NewProductMenu } from "./products/new-product-menu";
import { CreateStorefrontButton } from "./catalog/storefront-actions";
import { artwork } from "./catalog-list";
import { CatalogArtwork } from "./catalog-artwork";
import { Progress } from "./ui/progress";
import { status } from "./order-status";

type Rows = Awaited<ReturnType<typeof overviewOrders>>;
const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
function money(amount: number, currency: string) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount / 100);
}
function totals(rows: Rows, average = false) {
  const sums = new Map<string, { count: number; total: number }>();
  for (const r of rows) {
    if (!r.currency || r.amount_total == null) continue;
    const code = r.currency.toUpperCase();
    const sum = sums.get(code) ?? { count: 0, total: 0 };
    sum.count++;
    sum.total += r.amount_total;
    sums.set(code, sum);
  }
  return (
    [...sums]
      .map(([code, s]) => money(average ? Math.round(s.total / s.count) : s.total, code))
      .join(" + ") || (average || rows.length ? "N/A" : "$0.00")
  );
}
export function DashboardView({
  products,
  orders,
  now,
  since,
  days,
  place,
  storefronts,
  enabled,
}: {
  products: CatalogProduct[];
  orders: Rows;
  now: Date;
  since: Date;
  days: number;
  place: string;
  storefronts: { id: string; name: string }[];
  enabled: boolean;
}) {
  const period = orders.filter((o) => new Date(o.created_at) >= since && new Date(o.created_at) <= now);
  const recent = orders.slice(0, 5);
  const live = products.filter((p) => p.status === "published").length;
  const drafts = products.length - live;
  const physical = orders.filter(
    (o) => o.kind === "physical" && (o.fulfillment_status ?? "needs_ordering") === "needs_ordering",
  ).length;
  const pending = orders.filter((o) => o.kind !== "physical" && o.email_status === "pending").length;
  const href = (id: string, d: number) => "/admin?" + new URLSearchParams({ in: id, days: String(d) });
  const productLink = "/admin/products?in=" + encodeURIComponent(place);
  const range = date.format(since) + " to " + date.format(now);
  return (
    <div className="ws overview">
      <header className="ws-title">
        <h1>Overview</h1>
        <NewProductMenu overview storefronts={enabled} />
        <WorkspaceFilter
          icon="store"
          label="Store"
          value={place}
          options={[
            { id: "all", name: "All stores" },
            { id: "standalone", name: "Standalone" },
            ...storefronts,
          ].map((s) => ({ value: s.id, label: s.name, href: href(s.id, days) }))}
        />
      </header>
      <section className="ws-card ws-sales">
        <div className="ws-between">
          <h2>Sales overview</h2>
          <WorkspaceFilter
            icon="calendar"
            label="Sales period"
            value={String(days)}
            options={[7, 14, 30, 90].map((d) => ({
              label: "Last " + d + " days",
              value: String(d),
              href: href(place, d),
            }))}
          />
        </div>
        <dl>
          {[
            ["Gross sales", totals(period)],
            ["Orders", String(period.length)],
            ["Avg. order value", totals(period, true)],
          ].map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd className={value.length > 10 ? "ws-long" : ""}>{value}</dd>
            </div>
          ))}
        </dl>
        <div className="ws-note">
          <CalendarDays size={21} />
          <span>
            {period.length ? "Sales" : "No orders"} from {range}.
          </span>
          {days !== 90 ? (
            <Link href={href(place, 90)}>
              View last 90 days <ArrowRight />
            </Link>
          ) : (
            <Link href={href(place, 14)}>
              View last 14 days <ArrowRight />
            </Link>
          )}
        </div>
      </section>
      <div className="ws-columns">
        <section className="ws-card ws-recent">
          <div className="ws-between">
            <h2 id="overview-recent-orders">Recent orders</h2>
            <Link href="/admin/orders">
              View all orders <ArrowUpRight />
            </Link>
          </div>
          {recent.length ? (
            <>
              <ul className="overview-orders" aria-labelledby="overview-recent-orders" role="list">
                {recent.map((order) => {
                  const product = products.find((item) => item.id === order.product_id);
                  const name = order.cart || order.physical || order.digital || product?.name || "Unavailable product";
                  return (
                    <li key={order.id}>
                      <CatalogArtwork physical={order.kind === "physical"} src={product ? artwork(product) : null} />
                      <div className="overview-order-product">
                        <strong>{name}</strong>
                        {status(order)}
                      </div>
                      <div className="overview-order-total">
                        <strong>{order.currency && order.amount_total !== null ? money(order.amount_total, order.currency) : "\u2014"}</strong>
                        <time dateTime={order.created_at}>{date.format(new Date(order.created_at))}</time>
                      </div>
                    </li>
                  );
                })}
              </ul>
              <footer className="ws-between">
                <span>
                  Latest {recent.length} {recent.length === 1 ? "order" : "orders"}
                </span>
                <span>
                  Gross sales <b>{totals(recent)}</b>
                </span>
              </footer>
            </>
          ) : (
            <div className="empty-state">
              <CalendarDays />
              <p>Orders will appear here after your first sale.</p>
            </div>
          )}
        </section>
        <section className="ws-card ws-status">
          <div className="ws-between">
            <h2>Store status</h2>
            {pending + physical ? (
              <Link href={physical ? "/admin/fulfillment" : "/admin/orders"}>
                <BellRing />
                {pending + physical} pending
              </Link>
            ) : (
              <span className="ws-good">
                <CheckCircle2 /> All clear
              </span>
            )}
          </div>
          <div className="ws-between">
            <Link href={productLink + "&status=published"}>Live products</Link>
            <span>
              <b>{live}</b> of {products.length}
            </span>
          </div>
          <Progress aria-label="Live products" value={products.length ? (100 * live) / products.length : 0} />
          <footer className="ws-between">
            {drafts} {drafts === 1 ? "draft" : "drafts"}
            <Link href={productLink + "&status=draft"}>
              Review drafts <ArrowUpRight />
            </Link>
          </footer>
        </section>
        <nav className="ws-card ws-quick" aria-label="Quick actions">
          <h2>Quick actions</h2>
          {enabled && <CreateStorefrontButton quick label="Create storefront" />}
          <Link href="/admin/fulfillment">
            <Truck />
            Fulfilment queue
            <ArrowRight />
          </Link>
          <Link href="/admin/settings">
            <Settings />
            Store settings
            <ArrowRight />
          </Link>
        </nav>
      </div>
    </div>
  );
}
