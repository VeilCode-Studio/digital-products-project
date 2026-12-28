import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { checkProfit, deleteSale, saveSale, startSale, stopSale } from "@/lib/sales";

export const runtime = "nodejs";

/** Sales (/admin/discounts): draft one, check its profit, start it, stop it. Every action needs the owner. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    const body = await jsonObject(req, 40_000);
    let result: unknown;
    switch (body.action) {
      case "check": result = { profit: await checkProfit(body, storeId) }; break;
      case "save": result = { sale: await saveSale(body, storeId) }; break;
      case "start": result = { sale: await startSale(body, storeId) }; break;
      case "stop": result = { sale: await stopSale(body.id, storeId) }; break;
      case "delete": await deleteSale(body.id, storeId); result = {}; break;
      default: throw new HttpError(400, "Unknown action.");
    }
    return Response.json({ ok: true, ...(result as object) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
