import { notFound } from "next/navigation";
import { STORE_UUID } from "@/lib/storefront-paths";
import { findCheckout } from "@/lib/checkout";
import { findOrder } from "@/lib/orders";
import { receiptView } from "@/lib/receipt-view";
import { MAX_DOWNLOADS, TOKEN_LIFETIME_DAYS } from "@/lib/tokens";
import { CartReceipt } from "@/components/catalog/cart-receipt";
import { requestedStorefrontId } from "@/lib/storefront-request";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Your order",
  robots: { index: false, follow: false },
};
export default async function Receipt({
  params,
  searchParams,
}: {
  params: Promise<{ storeId: string }>;
  searchParams: Promise<{ ref?: string }>;
}) {
  const { storeId } = await params,
    { ref } = await searchParams;
  if (!STORE_UUID.test(storeId) || !ref || !STORE_UUID.test(ref)) notFound();
  const checkout = await findCheckout(ref, storeId);
  if (!checkout?.cart_snapshot) notFound();
  const storefrontId = await requestedStorefrontId();
  if (storefrontId && checkout.cart_snapshot.storefrontId !== storefrontId)
    notFound();
  const order = checkout.stripe_session_id
    ? await findOrder(checkout.stripe_session_id)
    : null;
  return (
    <CartReceipt
      storeId={storeId}
      storefrontId={checkout.cart_snapshot.storefrontId}
      reference={ref}
      paid={order?.store_id === storeId}
      view={receiptView(checkout.cart_snapshot, { days: TOKEN_LIFETIME_DAYS, downloads: MAX_DOWNLOADS })}
    />
  );
}
