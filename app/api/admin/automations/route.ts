import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { automationView, followUps, previewStep, saveAutomation, savedSummary, seriesOf, switchAutomation, testStep } from "@/lib/email-automations";
import { ownShop } from "@/lib/email-senders";
import { enforceScopedRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const maxDuration = 60;
const headers = { "Cache-Control": "no-store" };

/** What follows a sign-up, for the pages that collect email addresses (components/sign-up-follow-up.tsx). */
export async function GET() {
  try {
    const { storeId } = await requireWorkspace();
    return Response.json({ shops: await followUps(storeId) }, { headers });
  } catch (error) { return apiError(error); }
}

/** Email Automations (/admin/automations): save a series, switch it on or off, preview an email or send a test. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId, user } = await requireWorkspace();
    const body = await jsonObject(req, 160_000);
    switch (body.action) {
      case "preview": { await enforceScopedRateLimit("email-preview", storeId); const { subject, html } = await previewStep(body, storeId); return Response.json({ ok: true, subject, html }, { headers }); }
      case "test":
        await enforceScopedRateLimit("email-test", storeId);
        await testStep(body, user.email, storeId);
        return Response.json({ ok: true }, { headers });
      case "save": {
        await enforceScopedRateLimit("email-save", storeId);
        const result = await saveAutomation(body, storeId);
        if (body.quiet === true) return Response.json({ ok: true, saved: await savedSummary(result, storeId) }, { headers });
        break;
      }
      case "switch": await switchAutomation(body, storeId); break;
      default: throw new HttpError(400, "Unknown action.");
    }
    return Response.json({ ok: true, automation: await automationView(storeId, await ownShop(body.shop, storeId), seriesOf(body.series)) }, { headers });
  } catch (error) { return apiError(error); }
}
