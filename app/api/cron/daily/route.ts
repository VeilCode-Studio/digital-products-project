import { timingSafeEqual } from "node:crypto";
import { sendReviewRequests } from "@/lib/reviews";
import { checkCjPrices } from "@/lib/margins";
import { syncCjOrders, syncMerchantCjOrders } from "@/lib/cj-orders";
import { renewCjSubscriptions } from "@/lib/cj-webhooks";
import { recoverDomainPurchases } from "@/lib/domain-purchase-recovery";
import { sendDomainReminders } from "@/lib/domain-expiry";
import { cleanupStaleRecords, forgetVisits } from "@/lib/cleanup";
import { sendExpiryNotices } from "@/lib/subscription-expiry";
import { checkCjHealth } from "@/lib/integration-checks";
import { checkCjWallet } from "@/lib/cj-wallet";
import { syncPrintfulOrders } from "@/lib/printful";
import { cleanupPrintfulMockupJobs } from "@/lib/mcp/printful-jobs";
import { publishDuePins, refreshPinterestTokens, retryPinterestEvents } from "@/lib/pinterest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * The once-a-day job (vercel.json crons). Vercel calls it with "Authorization: Bearer <CRON_SECRET>";
 * without that secret configured it refuses to run. Each task runs on its own, so one failing never
 * stops the others.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return Response.json({ error: "CRON_SECRET is not set." }, { status: 503 });
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const results: Record<string, unknown> = {};
  // Domain recovery uses Stripe/Vercel independently of the CJ rate limit and runs alongside its tasks.
  const domainRecovery = recoverDomainPurchases().then((result) => { results.domainPurchases = result; })
    .catch(() => { results.domainPurchases = { error: true }; });
  const mockupCleanup = cleanupPrintfulMockupJobs().catch(() => { results.printfulMockupCleanup = { error: true }; });
  // CJ allows about a call a second, so its tasks share the minute: a health check (alerts the owner if the
  // key or API access stopped working), tracking, then prices.
  const tasks: [string, () => Promise<unknown>][] = [
    // First, so nothing slower can use up its time: the privacy pages promise it.
    ["visitIds", () => forgetVisits()],
    ["reviewRequests", () => sendReviewRequests()], ["cjHealth", () => checkCjHealth()], ["cjWallet", () => checkCjWallet()], ["cjOrders", () => syncCjOrders(30, 15_000)], ["merchantCjOrders", () => syncMerchantCjOrders()], ["cjPrices", () => checkCjPrices(25, 25_000)], ["cjSubscriptions", () => renewCjSubscriptions()], ["cleanup", () => cleanupStaleRecords()], ["expiryNotices", () => sendExpiryNotices()], ["domainReminders", () => sendDomainReminders()], ["printfulOrders", () => syncPrintfulOrders(40, 20_000)], ["pinterestPins", () => publishDuePins(40)], ["pinterestEvents", () => retryPinterestEvents(50)], ["pinterestTokens", () => refreshPinterestTokens(25)],
  ];
  for (const [name, task] of tasks) {
    try { results[name] = await task(); }
    catch (error) { console.error(`Daily task failed: ${name}`, error instanceof Error ? error.message.slice(0, 200) : ""); results[name] = { error: true }; }
  }
  await Promise.all([domainRecovery, mockupCleanup]);
  return Response.json({ ok: true, results }, { headers: { "Cache-Control": "no-store" } });
}
