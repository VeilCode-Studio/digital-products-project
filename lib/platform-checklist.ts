import "server-only";
import { PLATFORM_TICKS } from "./checklist-shared";
import { loadTicks } from "./checklist-ticks";
import { STORE_ID } from "./store-config";
import { getDeployment } from "./env";
import { cjBalance, cjConfigured, cjSubscribedProducts } from "./cj";

// PodStore's own list: environment keys, scheduled jobs, hosting plans and the platform's CJ account. Shown under
// Platform controls to the platform owner only; what each store needs is in lib/checklist.ts.
// Never includes secret values, only whether they're set.

export type LiveCheck = {
  id: string; title: string; detail: string;
  status: "done" | "todo" | "warn";
  link?: { href: string; label: string };
  /** Only the owner can say, so it has a box to tick. */
  tick?: boolean;
  /** A button the page shows to fix it from there. */
  action?: "connect-cj";
};

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

export async function platformChecks(): Promise<{ production: boolean; checks: LiveCheck[] }> {
  const production = getDeployment().production;
  const checks: LiveCheck[] = [];
  const cj = cjConfigured();

  checks.push(cj
    ? { id: "cj-key", status: "done", title: "CJ is connected", detail: "CJ_API_KEY is set in this environment." }
    : { id: "cj-key", status: "todo", title: "Connect CJ", detail: "Add CJ_API_KEY to this environment in Vercel (Settings → Environment Variables), then redeploy." });

  checks.push(process.env.CRON_SECRET?.trim()
    ? { id: "cron", status: "done", title: "The daily job can run", detail: "CRON_SECRET is set, so tracking, prices, stock and review requests are checked every day." }
    : { id: "cron", status: "todo", title: "Let the daily job run", detail: "Add CRON_SECRET (any long random text) in Vercel. Without it, tracking, price, stock and review checks never run." });

  if (cj) {
    const [balance, subscribed] = await Promise.all([cjBalance().catch(() => null), production ? cjSubscribedProducts().catch(() => null) : Promise.resolve(null)]);
    checks.push(balance === null
      ? { id: "cj-balance", status: "warn", title: "CJ wallet balance", detail: "CJ didn't answer just now. Reload to check your balance." }
      : balance <= 0
        ? { id: "cj-balance", status: "todo", title: "Top up your CJ wallet", detail: "Your CJ balance is $0.00. Orders placed from your own Fulfilment page are paid from it, so top it up in CJ (My CJ → Wallet) first." }
        : { id: "cj-balance", status: balance < 5000 ? "warn" : "done", title: "CJ wallet balance", detail: `$${(balance / 100).toFixed(2)} available.${balance < 5000 ? " That covers only a few orders; top up before running ads." : ""}` });
    checks.push(!production
      ? { id: "cj-updates", status: "warn", title: "Instant CJ updates (live store only)", detail: "Connect these from the live site. CJ can't reach staging, and it allows one address per account." }
      : subscribed
        ? { id: "cj-updates", status: "done", title: "Instant CJ updates are on", detail: `CJ tells the store about tracking, stock and product changes within minutes (${plural(subscribed, "product")} watched). Connecting again is safe.`, action: "connect-cj" }
        : { id: "cj-updates", status: "todo", title: "Turn on instant CJ updates", detail: "Orders get tracking and stock alerts land within minutes instead of once a day. Link at least one variant to CJ first.", action: "connect-cj" });
  }

  const ticks = await loadTicks(STORE_ID);
  const tick = (id: (typeof PLATFORM_TICKS)[number], title: string, detail: string) => checks.push({ id, title, detail, tick: true, status: ticks.state("platform", id) ? "done" : "todo" });
  tick("vercel", "Vercel Pro before selling at volume", "The Hobby plan is for non-commercial use.");
  tick("supabase", "Supabase Pro for the live database", "Free projects pause after a quiet week, which would take every store offline.");
  return { production, checks };
}
