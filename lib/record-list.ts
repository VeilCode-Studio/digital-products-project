// Searching, filtering, sorting and paging the admin's long lists: sales, codes, subscribers, campaigns (components/record-list.tsx).
// The choices live in the address, so a reload or the Back button keeps them. Pure and client-safe.

export const SORTS = { newest: "Newest first", oldest: "Oldest first", ending: "Ending soonest", orders: "Most orders", revenue: "Most revenue", name: "Name A to Z" } as const;
export type SortKey = keyof typeof SORTS;
/** The ways a list can be sorted, in its own words. */
export type SortLabels = Partial<Record<SortKey, string>>;
export const SIZES = [10, 25, 50] as const;

/** What a row is found, filtered and sorted by. */
export type RecordFacts = {
  state: string; name: string; text: (string | null | undefined)[];
  /** The storefronts it belongs to; null when it works in all of them. */
  storefrontId: string | string[] | null;
  createdAt: string; endsAt: string | null; orders: number; revenue: number; currency: string | null;
};
export type RecordView = { q: string; state: string; store: string; sort: SortKey; size: number; page: number };
export const FIRST_VIEW: RecordView = { q: "", state: "all", store: "all", sort: "newest", size: 25, page: 1 };

/** Every status, in the order the filters offer them. */
export const SALE_STATES = ["Running", "Scheduled", "Draft", "Stopped", "Expired"] as const;
export const CODE_STATES = ["Live", "Paused", "Stopped", "Expired", "Used up", "Not started"] as const;

export const SUBSCRIBER_STATES = ["Subscribed", "Not subscribed", "Unsubscribed"] as const;
export const CAMPAIGN_STATES = ["Draft", "Partly sent", "Sent"] as const;

export const stateKey = (state: string) => state.toLowerCase().replace(/\s+/g, "-");

type Params = Record<string, string | string[] | undefined>;
/** Reads the address. Anything that isn't a real choice falls back to the first view. */
export function readView(params: Params, states: readonly string[], stores: readonly string[]): RecordView {
  const text = (key: string) => (typeof params[key] === "string" ? params[key] : "");
  const state = text("status"), store = text("store"), sort = text("sort"), size = Number(text("size")), page = Number(text("page"));
  return {
    q: text("q").slice(0, 80),
    state: states.some((entry) => stateKey(entry) === state) ? state : "all",
    store: stores.includes(store) ? store : "all",
    sort: Object.hasOwn(SORTS, sort) ? (sort as SortKey) : "newest",
    size: SIZES.find((entry) => entry === size) ?? FIRST_VIEW.size,
    page: Number.isInteger(page) && page > 0 ? page : 1,
  };
}

/** The same choices as an address, leaving out the usual ones. Anything else in the address (`search`) is kept: a page may need it. */
export function viewAddress(path: string, view: RecordView, search = "") {
  const query = new URLSearchParams(search);
  const given: Record<string, string> = { q: view.q.trim(), status: view.state, store: view.store, sort: view.sort, size: String(view.size), page: String(view.page) };
  const usual: Record<string, string> = { q: "", status: "all", store: "all", sort: "newest", size: String(FIRST_VIEW.size), page: "1" };
  for (const [key, value] of Object.entries(given)) { query.delete(key); if (value !== usual[key]) query.set(key, value); }
  return query.size ? `${path}?${query}` : path;
}

const time = (iso: string | null) => (iso ? Date.parse(iso) : null);
function compare(sort: SortKey, now: number) {
  const newest = (a: RecordFacts, b: RecordFacts) => time(b.createdAt)! - time(a.createdAt)!;
  // What is still to end comes first, soonest at the top; then no end date; then what has ended, latest first.
  const group = (row: RecordFacts) => { const end = time(row.endsAt); return ["Expired", "Stopped", "Used up"].includes(row.state) || (end !== null && end <= now) ? 2 : end === null ? 1 : 0; };
  const by: Record<SortKey, (a: RecordFacts, b: RecordFacts) => number> = {
    newest, oldest: (a, b) => -newest(a, b),
    ending: (a, b) => group(a) - group(b) || ((time(a.endsAt) ?? 0) - (time(b.endsAt) ?? 0)) * (group(a) === 2 ? -1 : 1),
    orders: (a, b) => b.orders - a.orders,
    // Different currencies can't be compared, so each keeps to its own group; no revenue goes last.
    revenue: (a, b) => Number(!a.revenue) - Number(!b.revenue) || (a.currency ?? "").localeCompare(b.currency ?? "") || b.revenue - a.revenue,
    name: (a, b) => a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" }),
  };
  return (a: RecordFacts, b: RecordFacts) => by[sort](a, b) || newest(a, b);
}

/** The rows to show, and how many each status has within the search and storefront chosen. */
export function applyView<T>(rows: T[], facts: (row: T) => RecordFacts, view: RecordView, now = Date.now()) {
  const words = view.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const within = rows.map((row) => ({ row, facts: facts(row) })).filter(({ facts: of }) => {
    if (view.store !== "all" && of.storefrontId !== null && ![of.storefrontId].flat().includes(view.store)) return false;
    const text = [of.name, ...of.text].filter(Boolean).join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const counts: Record<string, number> = { all: within.length };
  for (const { facts: of } of within) counts[stateKey(of.state)] = (counts[stateKey(of.state)] ?? 0) + 1;
  const order = compare(view.sort, now);
  const found = within.filter(({ facts: of }) => view.state === "all" || stateKey(of.state) === view.state).sort((a, b) => order(a.facts, b.facts));
  const pages = Math.max(1, Math.ceil(found.length / view.size)), page = Math.min(view.page, pages), start = (page - 1) * view.size;
  return { counts, total: found.length, pages, page, start, rows: found.slice(start, start + view.size).map(({ row }) => row) };
}

/** Page numbers to offer: the ends, and those beside the current one. A null is a gap. */
export function pageNumbers(page: number, pages: number): (number | null)[] {
  const shown = Array.from({ length: pages }, (_, index) => index + 1).filter((entry) => pages <= 5 || entry === 1 || entry === pages || Math.abs(entry - page) <= 1);
  return shown.flatMap((entry, index) => (index && entry - shown[index - 1] > 1 ? [null, entry] : [entry]));
}
