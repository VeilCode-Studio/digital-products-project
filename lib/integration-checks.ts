import "server-only";
import { cjBalance, cjConfigured } from "./cj";
import { forgetIntegrationHealth, integrationAlerts, isAccessFailure, type IntegrationAlert } from "./integration-health";
import { HttpError } from "./http";
import { checkCjWallet } from "./cj-wallet";

/**
 * A cheap call that only works while the account and key do: run by the daily job, so a disabled key is
 * noticed even on a day with no orders, and by "Check now" in Platform controls.
 */
export async function checkCjHealth() {
  if (!cjConfigured()) return { checked: false, ok: false, message: "CJ_API_KEY isn't set in this environment." };
  forgetIntegrationHealth("cj");
  try {
    await cjBalance();
    return { checked: true, ok: true, message: "CJ answered normally." };
  } catch (error) {
    const message = error instanceof HttpError ? error.message : "Couldn't reach CJ.";
    return { checked: true, ok: false, accessProblem: isAccessFailure(error), message };
  }
}

export async function checkIntegrations() {
  const cj = await checkCjHealth();
  const wallet = cj.ok ? await checkCjWallet().catch(() => null) : null;
  return { result: cj, wallet, alerts: await integrationAlerts() };
}

// While an alert is open, the platform owner's admin pages re-test it every few minutes, so a fix made
// on CJ's side clears the banner on the next page load instead of waiting for the daily job.
const RECHECK_MS = 5 * 60_000;
const lastRecheck = new Map<string, number>();

export async function recheckOpenAlerts(alerts: IntegrationAlert[]): Promise<IntegrationAlert[]> {
  const due = alerts.filter((a) => a.status === "failing"
    && Date.now() - Math.max(Date.parse(a.last_failure_at ?? "") || 0, lastRecheck.get(a.provider) ?? 0) >= RECHECK_MS);
  if (!due.length) return alerts;
  for (const a of due) lastRecheck.set(a.provider, Date.now());
  // Never hold the page for long: a slow CJ answer just leaves the current state for this load.
  const run = async () => {
    if (due.some((a) => a.provider === "cj")) await checkCjHealth();
    if (due.some((a) => a.provider === "cj_wallet")) await checkCjWallet();
    return true;
  };
  const settled = await Promise.race([run(), new Promise<false>((r) => setTimeout(() => r(false), 6000))]).catch(() => false);
  return settled ? integrationAlerts() : alerts;
}
