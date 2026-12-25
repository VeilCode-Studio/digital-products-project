import { getEnv } from "@/lib/env";
import { downloadErrorUrl } from "@/lib/download-error";
import { getSupabase } from "@/lib/supabase";
import { consumeEmailFile } from "@/lib/email-automations";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

/** The private file link in an automation email: one counted use, then a short-lived signed file URL. */
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams, token = params.get("token");
  const invalid = () => new Response(null, { status: 302, headers: { ...headers, Location: downloadErrorUrl(params.get("shop")) } });
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return invalid();
  try {
    const product = await consumeEmailFile(token);
    if (!product?.storage_path) return invalid();
    const { data, error } = await getSupabase().storage.from(getEnv().SUPABASE_BUCKET).createSignedUrl(product.storage_path, 60, { download: product.download_filename ?? undefined });
    if (error || !data?.signedUrl) throw new Error("Could not sign download");
    return new Response(null, { status: 302, headers: { ...headers, Location: data.signedUrl } });
  } catch {
    console.error("Email file download failed");
    return Response.json({ error: "Download unavailable. Please try again shortly." }, { status: 503, headers });
  }
}
