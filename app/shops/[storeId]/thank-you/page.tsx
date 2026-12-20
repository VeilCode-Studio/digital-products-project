import Link from "next/link";
import { notFound } from "next/navigation";
import { getStore } from "@/lib/catalog";
import { findCheckout } from "@/lib/checkout";
import { findOrder } from "@/lib/orders";
import { storePath, STORE_UUID } from "@/lib/storefront-paths";
import { digitalOffers } from "@/lib/thank-you-offers";
import { ThankYouOffers } from "@/components/site/thank-you-offers";
import { pinterestForStorefront } from "@/lib/pinterest";
import { PinterestEvent } from "@/components/storefront/pinterest";
import { AdEvent } from "@/components/storefront/tiktok";
import { storefrontPixels } from "@/lib/storefront-pixels";
export const dynamic = "force-dynamic";
export const metadata = { title: "Your purchase", robots: { index: false, follow: false } };
export default async function ThankYou({ params, searchParams }: { params: Promise<{ storeId: string }>; searchParams: Promise<{ ref?: string }> }) {
  const { storeId } = await params;
  if (!STORE_UUID.test(storeId)) notFound();
  const store = await getStore(storeId).catch(() => null);
  if (!store) notFound();
  const { ref } = await searchParams;
  const checkout = ref && STORE_UUID.test(ref) ? await findCheckout(ref, storeId) : null;
  const order = checkout?.stripe_session_id ? await findOrder(checkout.stripe_session_id) : null;
  const paid = order?.store_id === storeId;
  const offers = paid ? await digitalOffers(ref, storeId) : { code: null, products: [] };
  // The Pinterest tag's checkout, with the checkout id as event_id so it pairs with the server's event (lib/pinterest.ts).
  const cart = paid ? checkout?.cart_snapshot : null;
  const pinterest = cart?.storefrontId ? await pinterestForStorefront(storeId, cart.storefrontId).catch(() => null) : null;
  const pinCheckout = pinterest?.tagId && cart && order && checkout ? {
    event_id: checkout.id, order_id: order.id, currency: (order.currency ?? cart.currency).toUpperCase(),
    value: (order.amount_total ?? checkout.amount) / 100, order_quantity: cart.lines.reduce((sum, line) => sum + line.quantity, 0),
    line_items: cart.lines.map((line) => ({ product_id: line.variantId ?? line.productId, product_name: line.name, product_price: line.unitAmount / 100, product_quantity: line.quantity })),
  } : null;
  // TikTok and Meta purchases, keyed by the checkout id so a reload never counts the sale twice.
  const pixels = cart?.storefrontId ? await storefrontPixels(storeId, cart.storefrontId) : null;
  const adPurchase = (pixels?.tiktokPixelId || pixels?.metaPixelId) && cart && order && checkout ? {
    eventId: checkout.id,
    params: { content_type: "product", currency: (order.currency ?? cart.currency).toUpperCase(), value: (order.amount_total ?? checkout.amount) / 100,
      contents: cart.lines.map((line) => ({ content_id: line.variantId ?? line.productId, content_name: line.name, quantity: line.quantity, price: line.unitAmount / 100 })) },
  } : null;
  return <main className="login-page"><section className="login-panel"><h1>{paid ? "Thank you for your purchase." : "Checking your payment"}</h1><p>{paid ? "Your download link will arrive at the email you used at checkout." : "Payment confirmation may take a moment. Your order email will confirm when it succeeds."}</p><ThankYouOffers offers={offers} />{adPurchase && <AdEvent event="Purchase" params={adPurchase.params} eventId={adPurchase.eventId} />}{pinCheckout && <PinterestEvent event="checkout" data={pinCheckout} />}<Link href={storePath(storeId)}>Back to {store.name}</Link><p><a href={`mailto:${store.support_email}`}>Contact support</a></p></section></main>;
}
