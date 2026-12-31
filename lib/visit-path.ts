// Visits to sales on the Analytics page: how many visits went on to each step, and which step loses the most.
// Plain figures in, plain figures out, so the rules can be checked without a database (tests/visit-path.test.ts).
import { SALE_SOURCE_LABELS, type SaleSource } from "./arrival";

export type PathCounts = { visits: number; viewed: number; added: number; checkouts: number; paid: number };
/** What the visit_report database function answers for one period. */
export type VisitReport = {
  total: PathCounts;
  /** Arrivals of UK and EU visitors who hadn't agreed to be counted: only a number. */
  notAsked: number;
  /** The first day this workspace's visits were counted, whatever the filters. */
  since: string | null;
  sources: ({ key: string } & PathCounts)[];
  places: ({ key: string } & PathCounts)[];
  products: ({ key: string } & PathCounts)[];
};
export const NO_VISITS: VisitReport = { total: { visits: 0, viewed: 0, added: 0, checkouts: 0, paid: 0 }, notAsked: 0, since: null, sources: [], places: [], products: [] };

export const PATH_STEPS = [
  { key: "visits", label: "Visits" },
  { key: "viewed", label: "Looked at a product" },
  { key: "added", label: "Added to bag or pressed Buy now" },
  { key: "checkouts", label: "Started checkout" },
  { key: "paid", label: "Paid" },
] as const;
export type PathKey = (typeof PATH_STEPS)[number]["key"];
export type LaterStep = Exclude<PathKey, "visits">;

/** Sources a visit can have. A code is only known at checkout, so pop-ups and discount codes aren't among them. */
export const NOT_VISIT_SOURCES: SaleSource[] = ["popup", "discount", "untracked"];
export const isVisitSource = (source: string) => source in SALE_SOURCE_LABELS && !NOT_VISIT_SOURCES.includes(source as SaleSource);

/** Below this many visits, a step's rate is mostly luck. */
export const ENOUGH_VISITS = 100;
/**
 * Rough rates for online shops, from published averages that disagree with each other: `typical` for the step, and
 * the rate `low` enough to be worth a look. A guide, not a target.
 */
export const RULE_OF_THUMB: Record<LaterStep, { typical: number; low: number }> = {
  viewed: { typical: 0.5, low: 0.4 },
  added: { typical: 0.06, low: 0.04 },
  checkouts: { typical: 0.5, low: 0.35 },
  paid: { typical: 0.45, low: 0.3 },
};
/** How far under its own earlier rate a step has to fall before it's called a drop. */
const OWN_DROP = 0.8;

/** The highest rate these figures could honestly stand for (Wilson score, 95%). Few visits leave it wide open. */
export function highestLikelyRate(reached: number, from: number) {
  if (!from) return 1;
  const z = 1.96, rate = reached / from, z2 = z * z;
  return Math.min(1, (rate + z2 / (2 * from) + z * Math.sqrt((rate * (1 - rate)) / from + z2 / (4 * from * from))) / (1 + z2 / from));
}

export type PathVerdict =
  | { kind: "few"; from: number; needed: number }
  | { kind: "steady" }
  | { kind: "drop"; step: LaterStep; from: number; reached: number; rate: number; basis: "own" | "typical"; compared: number };

/**
 * The step that falls furthest below what to expect: the store's own earlier rate, once that rests on enough visits,
 * or the rule of thumb. It only names one when chance can't explain it, and says so when there's too little to go on.
 * `start` is the first step the figures have: a single product's path begins at people looking at it.
 */
export function weakestStep(now: PathCounts, earlier: PathCounts | null, start: "visits" | "viewed" = "visits"): PathVerdict {
  const steps = PATH_STEPS.slice(start === "visits" ? 0 : 1).map((step) => step.key);
  const first = now[steps[0]];
  if (first < ENOUGH_VISITS) return { kind: "few", from: first, needed: ENOUGH_VISITS };
  let worst: (PathVerdict & { kind: "drop"; ratio: number }) | null = null;
  for (let index = 1; index < steps.length; index += 1) {
    const step = steps[index] as LaterStep, from = now[steps[index - 1]], reached = now[step];
    if (!from) break;
    const rate = reached / from, best = highestLikelyRate(reached, from);
    const consider = (basis: "own" | "typical", limit: number, compared: number) => {
      if (best >= limit) return;
      const ratio = rate / limit;
      if (!worst || ratio < worst.ratio) worst = { kind: "drop", step, from, reached, rate, basis, compared, ratio };
    };
    const before = earlier?.[steps[index - 1]] ?? 0;
    if (earlier && before >= ENOUGH_VISITS && earlier[step] > 0) consider("own", (earlier[step] / before) * OWN_DROP, earlier[step] / before);
    consider("typical", RULE_OF_THUMB[step].low, RULE_OF_THUMB[step].typical);
  }
  if (!worst) return { kind: "steady" };
  const { step, from, reached, rate, basis, compared } = worst as PathVerdict & { kind: "drop" };
  return { kind: "drop", step, from, reached, rate, basis, compared };
}

type Tool = { href: string; label: string };
/** What usually helps at each step, and where to do it. `product` is set when the report is about one product. */
export function helpFor(step: LaterStep | "few", product: { id: string } | null = null): { advice: string; tools: Tool[] } {
  const editor = product ? { href: `/admin/products/${product.id}`, label: "Edit this product" } : null;
  switch (step) {
    case "few": return { advice: "Bringing more people in comes first.", tools: [{ href: "/admin/channels", label: "Channels" }, { href: "/admin/links", label: "Short links" }] };
    case "viewed": return { advice: "People arrive but don't open a product. Put your best products higher on the home page, and link ads straight to a product.", tools: [{ href: "/admin/site", label: "Edit your storefront" }, { href: "/admin/links", label: "Link to a product" }] };
    case "added": return { advice: "People look but don't add it. Check the photos, the price and the first lines, add reviews, or try an offer.", tools: [...(editor ? [editor] : [{ href: "/admin/products", label: "Products" }]), { href: "/admin/reviews", label: "Reviews" }, { href: "/admin/discounts/sale", label: "Run a sale" }] };
    case "checkouts": return { advice: "People fill a bag and stop there. Delivery cost is a common reason: check what they're charged, or offer free shipping over an amount.", tools: [{ href: "/admin/settings", label: "Delivery settings" }, { href: "/admin/site", label: "Free-shipping goal" }] };
    case "paid": return { advice: "People reach payment and leave. See who left and send them their link back.", tools: [{ href: "/admin/orders", label: "Abandoned checkouts" }] };
  }
}
