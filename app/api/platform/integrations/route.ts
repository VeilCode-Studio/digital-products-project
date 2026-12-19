import { requirePlatformAdmin } from "@/lib/platform-admin";
import { integrationAlerts } from "@/lib/integration-health";
import { checkIntegrations } from "@/lib/integration-checks";
import { apiError, sameOrigin } from "@/lib/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };
export async function GET() {
  try { await requirePlatformAdmin(); return Response.json({ alerts: await integrationAlerts() }, { headers }); } catch (e) { return apiError(e); }
}
/** "Check now": calls CJ once and returns the updated status. */
export async function POST(req: Request) {
  try { sameOrigin(req); await requirePlatformAdmin(); return Response.json(await checkIntegrations(), { headers }); } catch (e) { return apiError(e); }
}
