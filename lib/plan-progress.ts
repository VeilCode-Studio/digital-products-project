import { PLANS, type WorkspaceBilling } from "./billing-plans";

const DAY = 86_400_000;
export type PlanProgress = {
  /** "Free trial", "Grow plan"… */
  label: string;
  day: number;
  total: number;
  /** "Trial ends 2 Jan", "Renews 17 Jan", "Ends 17 Jan". */
  detail: string;
  /** Three days or fewer left on a trial or a plan that won't renew. */
  ending: boolean;
};

const fmt = (ms: number) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(ms));

function progress(label: string, start: number, end: number, now: number, detail: string, endingKind: boolean): PlanProgress | null {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= now || start >= end) return null;
  const total = Math.max(1, Math.round((end - start) / DAY));
  const day = Math.min(total, Math.max(1, Math.floor((now - start) / DAY) + 1));
  return { label, day, total, detail, ending: endingKind && end - now <= 3 * DAY };
}

/**
 * Where the workspace is in its current trial or billing period, for the quiet "day 6 of 14" chip in the
 * admin top bar. Null when there's nothing running (billing off, expired, on hold).
 */
export function planProgress(billing: WorkspaceBilling | null | undefined, trialStartedAt: string | null, now = Date.now()): PlanProgress | null {
  if (billing?.risk_hold) return null;
  if (billing?.status === "active" && billing.plan !== "build") {
    const end = Date.parse(billing.paid_through ?? "");
    if (!Number.isFinite(end)) return null;
    const start = new Date(end);
    if (billing.interval === "year") start.setUTCFullYear(start.getUTCFullYear() - 1);
    else start.setUTCMonth(start.getUTCMonth() - 1);
    const name = `${PLANS[billing.plan].name} plan`;
    return progress(name, start.getTime(), end, now, `${billing.cancel_at_period_end ? "Ends" : "Renews"} ${fmt(end)}`, billing.cancel_at_period_end);
  }
  if (billing?.status === "trialing") {
    const end = Date.parse(billing.trial_end ?? "");
    return progress("Free trial", end - 14 * DAY, end, now, `Trial ends ${fmt(end)}`, true);
  }
  if ((!billing || billing.status === "none") && !billing?.trial_used) {
    const start = Date.parse(trialStartedAt ?? "");
    return progress("Free trial", start, start + 14 * DAY, now, `Trial ends ${fmt(start + 14 * DAY)}`, true);
  }
  return null;
}
