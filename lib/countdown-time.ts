// Converting between an ISO time (how countdowns are saved, in UTC) and the value of an
// <input type="datetime-local">, which is in the owner's own time zone. Used in the browser only.

/** "2026-12-24T18:00:00.000Z" → "2026-12-24T19:00" for someone in UTC+1. Empty for no date. */
export function toLocalInput(iso: string | null | undefined) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}
/** The reverse: a datetime-local value read in the owner's time zone, saved as ISO. Empty stays empty. */
export function fromLocalInput(value: string) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}
/** A valid countdown end, as ISO, or null. Anything over a year away is refused as a likely typo. */
export function parseCountdownEnd(value: unknown, now = Date.now()) {
  if (value == null || value === "") return null;
  if (typeof value !== "string" || value.length > 40) return undefined;
  const time = Date.parse(value);
  if (!Number.isFinite(time) || time > now + 366 * 86_400_000) return undefined;
  return new Date(time).toISOString();
}
