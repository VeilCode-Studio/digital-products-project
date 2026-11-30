import { notFound } from "next/navigation";
import { STORE_UUID } from "@/lib/storefront-paths";
import { findCheckout } from "@/lib/checkout";
import { findOrder } from "@/lib/orders";
import { CartReceipt } from "@/components/catalog/cart-receipt";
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
  const order = checkout.stripe_session_id
    ? await findOrder(checkout.stripe_session_id)
    : null;
  return (
    <CartReceipt
      storeId={storeId}
      reference={ref}
      paid={order?.store_id === storeId}
      hasPhysical={!!checkout.cart_snapshot.physical}
    />
  );
}
