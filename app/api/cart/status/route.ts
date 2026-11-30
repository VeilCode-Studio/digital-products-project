import { STORE_UUID } from "@/lib/storefront-paths";
import { findCheckout } from "@/lib/checkout";
import { findOrder } from "@/lib/orders";
export const runtime = "nodejs";
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams,
    store = q.get("storeId"),
    ref = q.get("ref");
  const headers = { "Cache-Control": "no-store" };
  if (!store || !ref || !STORE_UUID.test(store) || !STORE_UUID.test(ref))
    return Response.json({ status: "unknown" }, { status: 400, headers });
  try {
    const checkout = await findCheckout(ref, store);
    const order =
      checkout?.cart_snapshot && checkout.stripe_session_id
        ? await findOrder(checkout.stripe_session_id)
        : null;
    return Response.json(
      { status: order?.store_id === store ? "paid" : "pending" },
      { headers },
    );
  } catch {
    return Response.json({ status: "pending" }, { status: 503, headers });
  }
}
