import type { Order } from "@/lib/orders";

export const deliveryLabels = {
  needs_ordering: "Needs ordering",
  ordered: "Ordered",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Cancelled",
  sent: "Email sent",
  pending: "Email pending",
};
export type Delivery = Pick<Order, "kind" | "fulfillment_status" | "email_status">;
export function delivery(order: Delivery) {
  return order.kind === "physical" ? (order.fulfillment_status ?? "needs_ordering") : order.email_status;
}
export function status(order: Delivery) {
  const value = delivery(order);
  return (
    <span className={"badge " + (["sent", "shipped", "delivered"].includes(value) ? "published" : "pending")}>
      {value === "pending" ? "Pending" : deliveryLabels[value]}
    </span>
  );
}
