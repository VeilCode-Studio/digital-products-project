import { enforceRateLimit } from "@/lib/rate-limit";
import { apiError, jsonObject } from "@/lib/http";
import { quoteBagCode } from "@/lib/bag-codes";
import { parseCartItems } from "@/lib/cart-checkout";

export const runtime = "nodejs";

// The bag's code box: what a code takes off this bag (lib/bag-codes.ts). Reads only; checkout checks it again.
export async function POST(req: Request) {
  try {
    await enforceRateLimit(req, "bag-code");
    const { storeId, storefrontId, code, items } = await jsonObject(req, 12_000);
    return Response.json(await quoteBagCode(storeId, storefrontId, code, parseCartItems(items)), { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
