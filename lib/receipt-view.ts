import type { CartSnapshot } from "./cart-types";
import { arrivalDays, businessDays } from "./delivery-days";
import { printfulVariantId } from "./printful-shared";

export type ReceiptView = {
  title: string;
  text: string;
  help: string;
  items: { key: string; name: string; detail: string; image: string | null; digital: boolean; /** How it reaches them, when an order has both kinds. */ how: string | null }[];
};

/** What a buyer is told once a bag order is paid: worded for what they bought, never for what they didn't. */
export function receiptView(cart: CartSnapshot, links: { days: number; downloads: number }): ReceiptView {
  const digital = cart.lines.filter((line) => line.digital), physical = cart.lines.filter((line) => !line.digital);
  const both = digital.length > 0 && physical.length > 0, one = cart.lines.length === 1;
  const parts = cart.physical?.items ?? [];
  const printed = parts.length > 0 && parts.every((item) => printfulVariantId(item.supplierSku));
  const single = physical.length === 1 && physical[0].quantity === 1;
  const arrival = arrivalDays(cart.physical?.shippingOptions[0], cart.physical?.processingDays);
  const arrives = arrival && businessDays(arrival);
  const items = cart.lines.map((line) => ({
    key: `${line.productId}:${line.variantId}`, name: line.name, image: line.image, digital: !!line.digital,
    detail: [line.label, line.quantity > 1 && `Quantity ${line.quantity}`].filter(Boolean).join(" · "),
    how: both ? (line.digital ? "By email" : "By delivery") : null,
  }));

  if (!physical.length) return {
    title: "Thank you. Check your inbox.",
    text: one
      ? `Your download link for ${digital[0].name} is on its way to your email. It works for ${links.days} days, up to ${links.downloads} downloads.`
      : `Your download links are on their way to your email, one for each item. Each works for ${links.days} days, up to ${links.downloads} downloads.`,
    help: "Nothing after a few minutes? Check your spam folder, or", items,
  };
  if (both) return {
    title: "Thank you. Some now, some on the way.",
    text: `Your receipt and ${digital.length === 1 ? "download link are" : "download links are"} on their way to your email. ${arrives ? `The rest should arrive in ${arrives}, and` : "The rest is being prepared, and"} we’ll email tracking when it ships.`,
    help: "Need to change your delivery address? Before it ships,", items,
  };
  return {
    title: `Thank you. We’re ${printed ? "making" : "getting"} ${single ? "it" : "them"} ${printed ? "for you" : "ready"}.`,
    text: `${arrives ? `Your ${one ? physical[0].name : "order"} should arrive in ${arrives}. ` : ""}Your receipt is on its way to your email, and we’ll send tracking as soon as your order ships.`,
    help: "Need to change your delivery address? Before it ships,", items,
  };
}
