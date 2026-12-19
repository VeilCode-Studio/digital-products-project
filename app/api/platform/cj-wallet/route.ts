import { requirePlatformAdmin } from "@/lib/platform-admin";
import { cjWallet } from "@/lib/cj-wallet";
import { apiError } from "@/lib/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The CJ wallet card's numbers: balance, waiting orders and suggested top-ups. */
export async function GET() {
  try {
    await requirePlatformAdmin();
    return Response.json({ wallet: await cjWallet() }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) { return apiError(e); }
}
