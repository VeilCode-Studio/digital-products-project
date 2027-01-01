import { timingSafeEqual } from "node:crypto";
import { runEmailAutomations } from "@/lib/email-automations";
import { recheckSenders } from "@/lib/email-senders";
import { recheckDomains } from "@/lib/domain-provider";
import { recoverDomainPurchases } from "@/lib/domain-purchase-recovery";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Every few minutes (vercel.json crons): finishes domain purchases, checks stores' domains and sending domains, then sends the automation emails that are due. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return Response.json({ error: "CRON_SECRET is not set." }, { status: 503 });
  const given = Buffer.from(req.headers.get("authorization") ?? ""), expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const results: Record<string, unknown> = {};
  const started = Date.now();
  // Beside the rest: it waits on Stripe and Vercel, not on our own work.
  const purchases = recoverDomainPurchases().then((result) => { results.domainPurchases = result; })
    .catch((error: unknown) => { console.error("Email job failed: domainPurchases", error instanceof Error ? error.message.slice(0, 200) : ""); results.domainPurchases = { error: true }; });
  for (const [name, task] of [["domains", () => recheckDomains()], ["senders", () => recheckSenders(3)], ["automations", () => runEmailAutomations(Math.max(5000, 42_000 - (Date.now() - started)))]] as const) {
    try { results[name] = await task(); }
    catch (error) { console.error(`Email job failed: ${name}`, error instanceof Error ? error.message.slice(0, 200) : ""); results[name] = { error: true }; }
  }
  await purchases;
  return Response.json({ ok: true, results }, { headers: { "Cache-Control": "no-store" } });
}
