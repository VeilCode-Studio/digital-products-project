import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { requireApp } from "@/lib/workspace-apps";
import { enforceRateLimit } from "@/lib/rate-limit";
import {
  artworkUpload, catalogCategories, catalogPage, catalogProduct, createPrintfulProduct, disconnectPrintful,
  mockupResult, printfulOverview, setHoldOrders, startMockups, submitPrintfulOrder, syncPrintfulOrder,
} from "@/lib/printful";
import { printfulShippingQuotes } from "@/lib/printful-shipping";

export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "no-store" };

/** The Printful builder and order controls (/admin/printful). Needs the Printful app. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    await requireApp(storeId, "printful");
    const body = await jsonObject(req, 64_000);
    const id = typeof body.orderId === "string" && /^[0-9a-f-]{36}$/.test(body.orderId) ? body.orderId : null;
    let result: object;
    switch (body.action) {
      case "overview": result = await printfulOverview(storeId); break;
      case "disconnect": await disconnectPrintful(storeId); result = await printfulOverview(storeId); break;
      case "hold": await setHoldOrders(storeId, body.hold); result = await printfulOverview(storeId); break;
      case "categories": result = { categories: await catalogCategories(storeId) }; break;
      case "catalog": result = await catalogPage(storeId, body.offset, body.categoryId); break;
      case "product": result = await catalogProduct(storeId, body.id); break;
      case "shipping": result = await printfulShippingQuotes(storeId, body.country, body.variantIds); break;
      case "upload": result = await artworkUpload(storeId, body.type); break;
      case "mockups":
        await enforceRateLimit(req, "printful-mockups");
        result = await startMockups(storeId, body); break;
      case "mockup": result = await mockupResult(storeId, body.taskId); break;
      case "create": result = await createPrintfulProduct(storeId, body); break;
      case "approve": case "retry":
        if (!id) throw new HttpError(400, "Choose an order.");
        await submitPrintfulOrder(id, storeId, { approve: true });
        result = await printfulOverview(storeId); break;
      case "sync":
        if (!id) throw new HttpError(400, "Choose an order.");
        await syncPrintfulOrder(id, storeId);
        result = await printfulOverview(storeId); break;
      default: throw new HttpError(400, "Unknown action.");
    }
    return Response.json({ ok: true, ...result }, { headers });
  } catch (error) { return apiError(error); }
}
