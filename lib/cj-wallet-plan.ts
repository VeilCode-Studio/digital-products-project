// What the CJ wallet pays for, and how much to keep in it. Pure: lib/cj-wallet.ts loads the numbers.
//
// Only one CJ call spends money: creating an order (createOrderV2 with payType 2, "pay from balance"),
// which the Fulfilment page's "Order on CJ" button runs. CJ takes the product cost plus the postage of the
// shipping method chosen, at that moment. Every other CJ call this app makes is free.

/** CJ's wallet, under My CJ → Wallet. If CJ moves the page, the link still opens My CJ. */
export const CJ_WALLET_URL = "https://www.cjdropshipping.com/my.html#/myWallet";
/** Postage for one light parcel to the US when a variant has no CJ shipping cost recorded (CJPacket-style lines). */
export const POSTAGE_ESTIMATE = 600;
/** Below this many average orders the card warns that the balance is running low. */
export const LOW_BALANCE_ORDERS = 3;

export type WalletAction = { title: string; where: string; charge: string };

export const WALLET_PAID_ACTIONS: WalletAction[] = [
  {
    title: "Order on CJ (pay from balance)",
    where: "Fulfilment → an order → Order on CJ",
    charge: "The order's product cost plus the postage of the shipping method you pick, taken the moment CJ accepts it. PodStore checks your balance first and stops if it's short.",
  },
];

export const FREE_CJ_ACTIONS: string[] = [
  "Searching and importing CJ products",
  "Daily price and stock checks",
  "Shipping quotes (Get CJ price)",
  "Order status and tracking sync",
  "Instant CJ updates (webhooks and product watching)",
  "Reading your wallet balance and the health check",
];

export type CatalogCost = { name: string; label: string; unitCost: number | null; supplierShipping: number | null };
export type WaitingOrder = { id: string; lines: { unitCost: number | null; supplierShipping: number | null; quantity: number }[] };

export type WalletEstimate = { name: string; label: string; product: number; postage: number; total: number; postageEstimated: boolean };
export type TopUpSuggestion = { label: string; detail: string; amount: number };
export type WalletPlan = {
  balance: number | null;
  perOrder: { average: number | null; low: number | null; high: number | null; products: WalletEstimate[] };
  waiting: { count: number; estimate: number; uncosted: number };
  /** What the waiting orders need beyond the balance. 0 when it covers them (or the balance is unknown). */
  shortfall: number;
  /** The least worth adding: the shortfall, or one average order when nothing is waiting. */
  minimumTopUp: number | null;
  suggestions: TopUpSuggestion[];
  status: "unknown" | "short" | "low" | "ok";
};

/** Rounds up to whole dollars in steps of $5, so suggestions are amounts you'd actually type. */
export const roundUpTo5 = (cents: number) => Math.ceil(Math.max(0, cents) / 500) * 500;

const postageOf = (supplierShipping: number | null) => supplierShipping ?? POSTAGE_ESTIMATE;

export function estimateOrder(order: WaitingOrder) {
  if (order.lines.some((line) => line.unitCost === null)) return null;
  const product = order.lines.reduce((sum, line) => sum + (line.unitCost ?? 0) * line.quantity, 0);
  // One parcel per order: the dearest line's postage stands in for the whole parcel.
  const postage = Math.max(0, ...order.lines.map((line) => postageOf(line.supplierShipping)));
  return product + postage;
}

export function buildWalletPlan(input: { balance: number | null; catalog: CatalogCost[]; waiting: WaitingOrder[] }): WalletPlan {
  const products = input.catalog
    .filter((item): item is CatalogCost & { unitCost: number } => item.unitCost !== null && item.unitCost > 0)
    .map((item) => {
      const postage = postageOf(item.supplierShipping);
      return { name: item.name, label: item.label, product: item.unitCost, postage, total: item.unitCost + postage, postageEstimated: item.supplierShipping === null };
    })
    .sort((a, b) => b.total - a.total);
  const totals = products.map((item) => item.total);
  const average = totals.length ? Math.round(totals.reduce((a, b) => a + b, 0) / totals.length) : null;

  let estimate = 0, uncosted = 0;
  for (const order of input.waiting) {
    const cost = estimateOrder(order);
    if (cost === null) uncosted++;
    else estimate += cost;
  }
  // An order without a known cost still needs money: count it at the average (or the postage alone).
  estimate += uncosted * (average ?? POSTAGE_ESTIMATE);

  const balance = input.balance;
  const shortfall = balance === null ? 0 : Math.max(0, estimate - balance);
  const unit = average ?? POSTAGE_ESTIMATE;
  const minimumTopUp = balance === null ? null : shortfall > 0 ? roundUpTo5(shortfall) : balance < unit ? roundUpTo5(unit - balance) : 0;

  const suggestions: TopUpSuggestion[] = [];
  if (shortfall > 0) suggestions.push({ label: "Clear waiting orders", detail: `${input.waiting.length} order${input.waiting.length === 1 ? "" : "s"} waiting to be placed`, amount: roundUpTo5(shortfall) });
  suggestions.push(
    { label: "Starter", detail: "About 5 orders", amount: roundUpTo5(unit * 5) },
    { label: "A week of sales", detail: "About 2 orders a day for 7 days", amount: roundUpTo5(unit * 14) },
    { label: "Ad launch buffer", detail: "About 30 orders, so a good ad day never stalls", amount: roundUpTo5(unit * 30) },
  );

  const status = balance === null ? "unknown" : shortfall > 0 ? "short" : balance < unit * LOW_BALANCE_ORDERS ? "low" : "ok";
  return {
    balance,
    perOrder: { average, low: totals.length ? Math.min(...totals) : null, high: totals.length ? Math.max(...totals) : null, products },
    waiting: { count: input.waiting.length, estimate, uncosted },
    shortfall, minimumTopUp, suggestions, status,
  };
}
