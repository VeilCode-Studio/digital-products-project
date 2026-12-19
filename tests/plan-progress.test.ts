import { describe, expect, it } from "vitest";
import { planProgress } from "../lib/plan-progress";
import type { WorkspaceBilling } from "../lib/billing-plans";

const DAY = 86_400_000;
const now = Date.parse("2026-12-19T12:00:00Z");
const row = (over: Partial<WorkspaceBilling>): WorkspaceBilling => ({
  store_id: "s", livemode: true, customer_id: null, subscription_id: null, plan: "build", status: "none", interval: null,
  trial_used: false, trial_end: null, paid_through: null, cancel_at_period_end: false, risk_hold: false,
  last_observed_at: "", created_at: "", ...over,
});

describe("planProgress", () => {
  it("counts the workspace trial from its start", () => {
    const p = planProgress(null, new Date(now - 5.5 * DAY).toISOString(), now);
    expect(p).toMatchObject({ label: "Free trial", day: 6, total: 14, ending: false });
  });
  it("flags the last three days of a trial", () => {
    expect(planProgress(null, new Date(now - 12 * DAY).toISOString(), now)?.ending).toBe(true);
  });
  it("shows the day of a monthly plan and when it renews", () => {
    const p = planProgress(row({ status: "active", plan: "grow", interval: "month", paid_through: "2027-01-07T12:00:00Z" }), null, now);
    expect(p).toMatchObject({ label: "Grow plan", day: 13, total: 31, detail: "Renews 7 Jan", ending: false });
  });
  it("says Ends for a cancelled plan and warns near the end", () => {
    const p = planProgress(row({ status: "active", plan: "launch", interval: "year", paid_through: new Date(now + 2 * DAY).toISOString(), cancel_at_period_end: true }), null, now);
    expect(p?.detail).toMatch(/^Ends /);
    expect(p?.ending).toBe(true);
  });
  it("shows nothing when expired, on hold or after a used trial", () => {
    expect(planProgress(null, new Date(now - 20 * DAY).toISOString(), now)).toBeNull();
    expect(planProgress(row({ status: "active", plan: "grow", interval: "month", paid_through: "2027-01-07T12:00:00Z", risk_hold: true }), null, now)).toBeNull();
    expect(planProgress(row({ trial_used: true }), new Date(now - DAY).toISOString(), now)).toBeNull();
  });
});
