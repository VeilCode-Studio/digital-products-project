import Link from "next/link";
import Image from "next/image";
import { ChevronRight, PackageOpen, TriangleAlert } from "lucide-react";
import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { fulfillmentCounts, FULFILLMENT_STATUSES, listPhysicalOrders, printfulAttention } from "@/lib/fulfillment";
import { addressView, dateLabel, orderRef, shipByLabel } from "@/lib/fulfil-view";
import { PRINTFUL_STATUS_LABELS } from "@/lib/printful-shared";
import { storefrontMediaBase } from "@/lib/storefront";
import { formatMoney } from "@/lib/store-config";
import { NavSection } from "@/components/admin-nav";
import { CjSyncButton } from "@/components/cj-sync";
import { cjPidFromUrl } from "@/lib/cj";
import { cjOrdering } from "@/lib/cj-connections";
import type { FulfillmentStatus, Order } from "@/lib/database.types";
import "@/components/fulfil-order.css";

export const dynamic = "force-dynamic";

const TABS: Record<FulfillmentStatus, { label: string; empty: string }> = {
  needs_ordering: { label: "Needs ordering", empty: "Nothing to order right now. New paid orders appear here first." },
  ordered: { label: "Ordered", empty: "No orders waiting for tracking." },
  shipped: { label: "Shipped", empty: "No orders in transit." },
  delivered: { label: "Delivered", empty: "Delivered orders will appear here." },
  cancelled: { label: "Cancelled", empty: "No cancelled orders." },
};

/** One order in the queue. Everything you can do with it is on its own page. */
function QueueRow({ order, mediaBase }: { order: Order; mediaBase: string }) {
  const snapshot = order.physical_snapshot, items = snapshot?.items ?? [], first = items[0];
  const status = order.fulfillment_status ?? "needs_ordering", due = shipByLabel(order), { place } = addressView(order);
  const more = items.length - 1, printful = order.printful_status;
  return <li id={`order-${order.id}`}>
    <Link className="fq-row" href={`/admin/fulfillment/${order.id}`}>
      <span className="fo-thumb is-small">{first?.imagePath && <Image src={mediaBase + first.imagePath} alt="" fill sizes="56px" />}</span>
      <span className="fq-main">
        <strong>{first ? `${first.quantity} × ${first.name}` : "Order"}{more > 0 ? ` and ${more} more` : ""}</strong>
        <small>Order {orderRef(order)}{snapshot?.brand.name ? ` · ${snapshot.brand.name}` : ""}</small>
        <small><time dateTime={order.created_at}>{dateLabel(order.created_at)}</time></small>
      </span>
      <span className="fq-who"><b>{order.customer_name ?? order.shipping_address?.name ?? order.email}</b>{place && <small>{place}</small>}</span>
      <span className="fq-state">
        {due && <span className={`badge ${due.tone}`}>{due.text}</span>}
        {printful && <span className={`badge ${["draft", "error", "failed", "onhold"].includes(printful) ? "warning" : "pending"}`}>Printful: {PRINTFUL_STATUS_LABELS[printful] ?? printful}</span>}
        {!due && order.tracking_number && <small>{order.tracking_carrier ? `${order.tracking_carrier} ` : ""}{order.tracking_number}</small>}
      </span>
      <strong className="fq-total">{order.amount_total !== null ? formatMoney(order.amount_total, order.currency ?? "usd") : "—"}</strong>
      <span className="fq-go">{status === "needs_ordering" ? "Fulfil order" : "Open"}<ChevronRight size={16} aria-hidden="true" /></span>
    </Link>
  </li>;
}

export default async function FulfillmentPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const requested = (await searchParams).status;
  const status = FULFILLMENT_STATUSES.includes(requested as FulfillmentStatus) ? requested as FulfillmentStatus : "needs_ordering";
  const [counts, orders, attention, ordering] = await Promise.all([fulfillmentCounts(storeId), listPhysicalOrders(status, storeId), printfulAttention(storeId), cjOrdering(storeId)]);
  const mediaBase = storefrontMediaBase();
  const cj = ordering === "ready";
  const wantsCj = !cj && status === "needs_ordering" && orders.some((order) => order.physical_snapshot?.items.some((item) => cjPidFromUrl(item.supplierUrl)));
  return <><NavSection href="/admin/fulfillment" />
    <div className="admin-page-heading"><div><span className="eyebrow">FROM SUPPLIER TO DOORSTEP</span><h1>Fulfilment</h1><p>Every physical order in one queue. Open an order to buy it from CJ or your supplier, follow Printful and add tracking. We&apos;ll keep the customer updated.</p></div>{cj && (status === "ordered" || status === "shipped") && <CjSyncButton />}</div>
    {attention.length > 0 && <div className="fulfil-attention" role="status">
      <TriangleAlert size={17} aria-hidden="true" />
      <strong>{attention.length === 1 ? "A Printful order needs you" : `${attention.length} Printful orders need you`}</strong>
      {attention.map((o) => <Link key={o.id} href={`/admin/fulfillment/${o.id}`}>
        Order {orderRef(o)} · {o.printful_status === "draft" ? "waiting for your approval" : "couldn't be sent"}
      </Link>)}
    </div>}
    {wantsCj && <div className="fulfil-attention" role="status">
      <TriangleAlert size={17} aria-hidden="true" />
      <strong>{ordering === "reconnect" ? "CJ stopped accepting your key" : "Order these from CJ without leaving PodStore"}</strong>
      <Link href="/admin/connections#cj">{ordering === "reconnect" ? "Connect CJ again" : "Connect your CJ account"}</Link>
    </div>}
    <nav className="fulfil-tabs" aria-label="Order status">
      {FULFILLMENT_STATUSES.map((key) => <Link key={key} href={`/admin/fulfillment?status=${key}`} className={key === status ? "active" : ""} aria-current={key === status ? "page" : undefined}>{TABS[key].label}<span>{counts[key]}</span></Link>)}
    </nav>
    <section className="workspace-panel fq">
      {orders.length
        ? <ul>{orders.map((order) => <QueueRow key={order.id} order={order} mediaBase={mediaBase} />)}</ul>
        : <div className="empty-state"><PackageOpen size={28} /><h3>{TABS[status].label}</h3><p>{TABS[status].empty}</p></div>}
    </section>
  </>;
}
