import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { domainEffects } from "@/lib/domain-move";
import { customerQuote } from "@/lib/domain-price";
import { connectDomain, checkDomain, removeDomain, switchDomain, searchDomain, rehearsePurchase, domainServiceState } from "@/lib/domain-provider";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET() {
  try {
    await requireWorkspace();
    return Response.json(await domainServiceState(), { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}

export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    const body = await jsonObject(req, 4_000);
    let result: object;
    switch (body.action) {
      case "connect": result = { domain: await connectDomain(body.productId, body.hostname, storeId) }; break;
      // A domain to replace the one the store has. Nothing moves until "switch".
      case "change": result = { domain: await connectDomain(body.productId, body.hostname, storeId, "next") }; break;
      case "effects": result = await domainEffects(body.id, storeId); break;
      case "switch": result = { domains: await switchDomain(body.id, body.to, storeId) }; break;
      case "check": result = { domain: await checkDomain(body.id, storeId) }; break;
      case "remove": await removeDomain(body.id, storeId); result = {}; break;
      case "search": result = { quotes: (await searchDomain(body.hostname)).map(customerQuote) }; break;
      case "rehearse": result = await rehearsePurchase(body.hostname, body.expectedPrice); break;
      default: throw new HttpError(400, "Unknown domain action.");
    }
    return Response.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
