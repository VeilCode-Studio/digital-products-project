import { addPartner, listPartners, removePartner } from "@/lib/billing-partners";
import { apiError, jsonObject, sameOrigin } from "@/lib/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
export async function GET() {
  try { return Response.json({ partners: await listPartners() }, { headers }); } catch (e) { return apiError(e); }
}
export async function POST(req: Request) {
  try { sameOrigin(req); return Response.json({ partners: await addPartner(await jsonObject(req, 2000)) }, { headers }); } catch (e) { return apiError(e); }
}
export async function DELETE(req: Request) {
  try { sameOrigin(req); return Response.json({ partners: await removePartner(await jsonObject(req, 2000)) }, { headers }); } catch (e) { return apiError(e); }
}
