import { getEnv } from "@/lib/env";
import { downloadErrorUrl } from "@/lib/download-error";
import { hashToken } from "@/lib/tokens";
import { getSupabase } from "@/lib/supabase";
import { resolveDeliveryProduct } from "@/lib/catalog";
export const runtime = "nodejs";
export async function GET(req: Request) {
  const headers = {
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
    env = getEnv(),
    token = new URL(req.url).searchParams.get("token");
  const invalid = () =>
    new Response(null, {
      status: 302,
      headers: {
        ...headers,
        Location: downloadErrorUrl(new URL(req.url).searchParams.get("shop")),
      },
    });
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return invalid();
  try {
    const { data, error } = await getSupabase().rpc("consume_cart_download", {
      p_hash: hashToken(token),
    });
    if (error) throw Error();
    const grant = data?.[0];
    if (!grant) return invalid();
    const product = await resolveDeliveryProduct(
      grant.product_id,
      grant.product_snapshot,
      grant.store_id,
    );
    if (!product) throw Error();
    const signed = await getSupabase()
      .storage.from(env.SUPABASE_BUCKET)
      .createSignedUrl(product.storagePath, 60, {
        download: product.downloadFilename,
      });
    if (signed.error || !signed.data?.signedUrl) throw Error();
    return new Response(null, {
      status: 302,
      headers: { ...headers, Location: signed.data.signedUrl },
    });
  } catch {
    return Response.json(
      { error: "Download unavailable. Please try again shortly." },
      { status: 503, headers },
    );
  }
}
