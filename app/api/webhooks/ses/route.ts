import { confirmSubscription, handleSesEvent, verifySns, type SnsMessage } from "@/lib/ses-events";

export const runtime = "nodejs";
const answer = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

/** Bounces and complaints from Amazon SES, by way of SNS. A 5xx makes SNS try again later. */
export async function POST(req: Request) {
  let message: SnsMessage;
  try {
    const body = await req.text();
    if (body.length > 300_000) return answer(413);
    message = JSON.parse(body) as SnsMessage;
  } catch { return answer(400); }
  try {
    if (!message || typeof message !== "object" || !(await verifySns(message))) return answer(403);
    if (message.Type === "SubscriptionConfirmation") return answer((await confirmSubscription(message)) ? 200 : 502);
    if (message.Type !== "Notification") return answer(200);
    let event: unknown;
    try { event = JSON.parse(message.Message); } catch { return answer(200); }
    if (event && typeof event === "object") await handleSesEvent(event);
    return answer(200);
  } catch (error) {
    console.error("SES event failed", error instanceof Error ? error.message.slice(0, 160) : "");
    return answer(503);
  }
}
