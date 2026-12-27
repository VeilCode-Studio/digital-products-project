import { enforceRateLimit } from "@/lib/rate-limit";
import { apiError, jsonObject } from "@/lib/http";
import { checkBagOffer } from "@/lib/bag-offer";

export const runtime = "nodejs";

// Checks the bag offer the moment it's added (lib/bag-offer.ts).
export async function POST(req: Request) {
  try {
    await enforceRateLimit(req, "bag-offer");
    const { storeId, storefrontId, productId, variantId } = await jsonObject(req, 2000);
    return Response.json(await checkBagOffer(storeId, storefrontId, productId, variantId), { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
