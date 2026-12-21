import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { addNote, deleteCustomer, extendTrial, sendAccountEmail, setPartner, setSuspended } from "@/lib/platform-customers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Every action checks for the platform owner itself (lib/platform-customers.ts).
const ACTIONS: Record<string, (body: Record<string, unknown>) => Promise<object>> = {
  suspend: (body) => setSuspended(body, true),
  restore: (body) => setSuspended(body, false),
  extend: extendTrial,
  reset: (body) => sendAccountEmail(body, "password"),
  verify: (body) => sendAccountEmail(body, "verification"),
  partner: setPartner,
  note: addNote,
  delete: deleteCustomer,
};

export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const body = await jsonObject(req, 4000);
    const action = typeof body.action === "string" && Object.hasOwn(ACTIONS, body.action) ? ACTIONS[body.action] : null;
    if (!action) throw new HttpError(400, "Unknown action.");
    return Response.json(await action(body), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return apiError(error);
  }
}
