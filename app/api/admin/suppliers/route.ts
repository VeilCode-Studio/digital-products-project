import { requireWorkspace } from "@/lib/workspace";
import { savedCosts } from "@/lib/variant-costs";
import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { enforceScopedRateLimit } from "@/lib/rate-limit";
import { withCjLookups } from "@/lib/cj-connections";
import { cjDetailsFromLink, cjQuotes, recordSupplierCosts } from "@/lib/supplier-costs";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Supplier details in the product editor and on Margins, for any workspace. Lookups only; nothing is ordered. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    const body = await jsonObject(req, 8_000);
    await enforceScopedRateLimit("supplier-lookup", storeId);
    let result: object;
    switch (body.action) {
      case "cj-product": result = { product: await withCjLookups(storeId, () => cjDetailsFromLink(body.url, body.fresh)) }; break;
      case "cj-shipping": result = await withCjLookups(storeId, () => cjQuotes(storeId, body.pid, body.country, body.vids, body.productId)); break;
      case "record-costs": {
        const recorded = await withCjLookups(storeId, () => recordSupplierCosts(storeId, body.productId, body.mode, body.changed, undefined, body.start));
        result = { ...recorded, costs: await savedCosts(storeId, String(body.productId)) }; break;
      }
      default: throw new HttpError(400, "Unknown action.");
    }
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
