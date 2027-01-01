// When a domain bought through PodStore can be renewed, and which reminder is due. Shared by the page and the daily job.

export const DAY = 86_400_000;
/** Renewing opens this long before the end, and stays open a while after: most extensions have a grace period. */
export const RENEW_EARLY = 90, RENEW_LATE = 30;
/** Days before the end that a reminder goes out. */
export const REMINDERS = [30, 14, 7, 1];

export function addYears(iso: string, years: number) {
  const date = new Date(iso);
  date.setUTCFullYear(date.getUTCFullYear() + years);
  return date.toISOString();
}
/** Whole days left, rounded up; 0 or less once it has expired. */
export const daysLeft = (expires: string, now = Date.now()) => Math.ceil((Date.parse(expires) - now) / DAY);
export const canRenew = (expires: string, now = Date.now()) => {
  const left = Date.parse(expires) - now;
  return left <= RENEW_EARLY * DAY && left >= -RENEW_LATE * DAY;
};
/** Whether `expires` is a later term than `from`: the registrar can move a date by hours, but a renewal adds a year. */
export const wasRenewed = (from: string, expires: string) => Date.parse(expires) - Date.parse(from) > 180 * DAY;

/** The reminder due now: the closest one reached, so a late job never sends two. "expired" within a week of the end. */
export function dueReminder(expires: string, now = Date.now()): string | null {
  const left = Date.parse(expires) - now;
  if (left <= 0) return left > -7 * DAY ? "expired" : null;
  const reached = REMINDERS.filter((days) => left <= days * DAY);
  return reached.length ? String(Math.min(...reached)) : null;
}
export const fullDay = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(iso));

/** A domain registered through PodStore, as the Domains page knows it. `renewing`: a renewal is under way. */
export type OwnedDomain = { hostname: string; expires: string; renewing: boolean };
export type RenewalQuote = { domain: string; expires: string; until: string; years: number; price: number };
