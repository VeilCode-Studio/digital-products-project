import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { requireApp } from "@/lib/workspace-apps";
import { enforceRateLimit } from "@/lib/rate-limit";
import {
  adAccounts, approvePin, audienceInsights, cancelPin, catalogFeeds, catalogueMatches, categoryDetail, categoryTrends, createBoard,
  createPinDraft, deletePin, disconnectPinterest, featuredTopics, feedDiagnostics, keywordTrends, listBoards, pinStats, pinnableProducts,
  pinterestOverview, publishDuePins, savePinterestStorefront, saveTrendIdea, setDailyPinLimit, supplierMatches, updatePinDraft,
} from "@/lib/pinterest";

export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "no-store" };
const RESEARCH = new Set(["keywords", "categories", "category", "topics", "audience", "adAccounts"]);

/** The Pinterest app's dashboard actions (/admin/pinterest). Needs the Pinterest app; everything is this workspace's own. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId, ownerId } = await requireWorkspace();
    await requireApp(storeId, "pinterest");
    const body = await jsonObject(req, 32_000);
    const action = typeof body.action === "string" ? body.action : "";
    if (RESEARCH.has(action)) await enforceRateLimit(req, "pinterest-research");
    let result: object;
    switch (action) {
      case "overview": result = await pinterestOverview(storeId); break;
      case "disconnect": await disconnectPinterest(storeId); result = await pinterestOverview(storeId); break;
      case "pinLimit": await setDailyPinLimit(storeId, body.limit); result = await pinterestOverview(storeId); break;
      case "storefront": await savePinterestStorefront(storeId, body); result = await pinterestOverview(storeId); break;
      // Research: live from Pinterest each time, never stored.
      case "keywords": {
        const trends = await keywordTrends(storeId, body);
        result = { ...trends, owned: Object.fromEntries(await Promise.all(trends.items.slice(0, 25).map(async (t) => [t.keyword, await catalogueMatches(storeId, t.keyword)]))) };
        break;
      }
      case "categories": result = await categoryTrends(storeId, body); break;
      case "category": result = await categoryDetail(storeId, body); break;
      case "topics": result = await featuredTopics(storeId, body); break;
      case "adAccounts": result = { accounts: await adAccounts(storeId) }; break;
      case "audience": result = await audienceInsights(storeId, body); break;
      case "saveIdea": result = { idea: await saveTrendIdea(storeId, body) }; break;
      // Catalogue
      case "catalogFeeds": result = { feeds: await catalogFeeds(storeId) }; break;
      case "feedCheck": result = await feedDiagnostics(storeId, { storefrontId: body.storefrontId, productId: body.productId }); break;
      case "suppliers": result = await supplierMatches(storeId, body.type); break;
      // Pins
      case "products": result = { products: await pinnableProducts(storeId) }; break;
      case "boards": result = { boards: await listBoards(storeId) }; break;
      case "createBoard": result = { board: await createBoard(storeId, body) }; break;
      case "createPin": await createPinDraft(storeId, ownerId, body); result = await pinterestOverview(storeId); break;
      case "updatePin": await updatePinDraft(storeId, body); result = await pinterestOverview(storeId); break;
      case "approvePin":
        if (body.publishNow === true) await enforceRateLimit(req, "pinterest-publish");
        await approvePin(storeId, ownerId, body); result = await pinterestOverview(storeId); break;
      case "cancelPin": await cancelPin(storeId, body.id); result = await pinterestOverview(storeId); break;
      case "deletePin": await deletePin(storeId, body.id); result = await pinterestOverview(storeId); break;
      case "publishDue":
        await enforceRateLimit(req, "pinterest-publish");
        result = { ...(await pinterestOverview(storeId)), run: await publishDuePins(10, storeId) }; break;
      case "pinStats": result = { stats: await pinStats(storeId, body.ids) }; break;
      default: throw new HttpError(400, "Unknown action.");
    }
    return Response.json({ ok: true, ...result }, { headers });
  } catch (error) {
    return apiError(error);
  }
}
