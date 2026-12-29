import { notFound } from "next/navigation";
import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { findPhysicalOrder, trackingLink } from "@/lib/fulfillment";
import { addressView, dateLabel, dayLabel, deliveryPromise, orderRef, paymentBreakdown, shipByLabel } from "@/lib/fulfil-view";
import { originalShipBy, promisedShipBy } from "@/lib/order-dates";
import { printfulVariantId } from "@/lib/printful-shared";
import { storefrontMediaBase } from "@/lib/storefront";
import { cjPidFromUrl } from "@/lib/cj";
import { cjOrdering } from "@/lib/cj-connections";
import { NavSection } from "@/components/admin-nav";
import { FulfilOrder } from "@/components/fulfil-order";

export const dynamic = "force-dynamic";

export default async function FulfilOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const order = await findPhysicalOrder((await params).id, storeId);
  if (!order) notFound();
  const snapshot = order.physical_snapshot, items = snapshot?.items ?? [], mediaBase = storefrontMediaBase(), notices = order.delay_notices ?? [];
  const status = order.fulfillment_status ?? "needs_ordering";
  const fromCj = status === "needs_ordering" && items.some((item) => cjPidFromUrl(item.supplierUrl));
  return <><NavSection href="/admin/fulfillment" />
    {/* A new status is a new set of steps, so what was open or half-typed for the last one goes. */}
    <FulfilOrder key={order.id} order={{
      id: order.id, ref: orderRef(order), status, placed: dateLabel(order.created_at), email: order.email,
      customer: (order.customer_name ?? order.shipping_address?.name ?? "").trim(), storefront: snapshot?.brand.name ?? null,
      currency: order.currency ?? snapshot?.currency ?? "usd", due: shipByLabel(order),
      items: items.map((item) => ({
        key: item.variantId, quantity: item.quantity, name: item.name, variant: item.variantLabel, sku: item.sku, unit: item.unitAmount,
        image: item.imagePath ? mediaBase + item.imagePath : null, printed: !!printfulVariantId(item.supplierSku),
        supplierUrl: item.supplierUrl?.startsWith("https://") ? item.supplierUrl : null, supplierSku: item.supplierSku,
      })),
      address: addressView(order), delivery: deliveryPromise(order), payment: paymentBreakdown(order),
      notices: notices.map((notice) => ({ key: notice.sentAt, text: `Delay notice sent ${dayLabel(notice.sentAt)}: new ship-by ${dayLabel(notice.shipBy)}${notice.reason ? ` (${notice.reason})` : ""}` })),
      delay: { shipBy: promisedShipBy(order), originalShipBy: originalShipBy(order), notices: notices.length },
      tracking: { number: order.tracking_number ?? null, carrier: order.tracking_carrier ?? null, url: order.tracking_url ?? null, emailed: !!order.tracking_email_sent_at },
      trackingHref: order.tracking_number ? trackingLink(order.tracking_number, order.tracking_url) : null,
      supplierRef: order.supplier_order_ref ?? null,
      cancelled: status === "cancelled" ? `Cancelled${order.cancelled_by === "customer" ? " by the customer" : ""}${order.cancelled_at ? ` on ${dayLabel(order.cancelled_at)}` : ""}.` : null,
      printful: order.printful_status ? { status: order.printful_status, error: order.printful_error ?? null, id: order.printful_order_id ?? null } : null,
      cj: fromCj ? await cjOrdering(storeId) : null,
    }} /></>;
}
