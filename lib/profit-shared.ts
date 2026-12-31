// What an order leaves once every offer that can meet on it has been taken off: bundle price, one code, free
// delivery and a creator's commission. Run a sale, discount codes, affiliates, free shipping and assistants all
// use this one sum. Pure and client-safe; lib/profit-check.ts reads the store and feeds it. Amounts are in minor units.
import { cardFee } from "./research.types";
import { discountedUnit, offerFor, type QuantityOffer } from "./store-page";
import { offerLabel, type Offer } from "./code-scope";
import { deliveryCharged, type DeliveryTerms } from "./unit-margin";
import { formatMoney } from "./store-config";

/** The most of one item a shopper can put in one order (lib/cart-checkout.ts). */
export const MOST_OF_ONE = 10;

/** A code that could be used. `everywhere`: Stripe's own page takes it too, so it can bring an order to nothing. */
export type CodeOffer = Offer & { code: string | null; everywhere: boolean };

export type OrderProfit = { profit: number | null; goods: number; commission: number; freeDelivery: boolean; unknown: "cost" | "delivery" | null };

/**
 * What an order of one item leaves. A cost PodStore doesn't know is never counted as nothing: the profit is null,
 * unless the order already loses money before it, which is certain either way.
 */
export function orderProfit(input: { price: number; quantity: number; currency: string; deals: readonly QuantityOffer[]; cost: number | null; shipping: number | null; code: Offer | null; commission: number; terms: (goods: number) => DeliveryTerms }): OrderProfit {
  const before = discountedUnit(input.price, offerFor(input.deals, input.quantity)) * input.quantity;
  const off = !input.code ? 0 : input.code.percent_off ? Math.round((before * input.code.percent_off) / 100) : input.code.currency === input.currency ? input.code.amount_off ?? 0 : 0;
  const goods = Math.max(0, before - off), terms = input.terms(before), commission = Math.round((goods * input.commission) / 100);
  const result = { goods, commission, freeDelivery: terms.paidBy === "store" };
  if (input.cost === null) return { ...result, profit: null, unknown: "cost" };
  const charged = input.shipping === null && terms.paidBy === "buyer" ? 0 : deliveryCharged(terms, input.shipping), taken = goods + charged;
  const profit = taken - input.cost * input.quantity - (input.shipping ?? 0) - (taken > 0 ? cardFee(taken) : 0) - commission;
  const missing = input.shipping === null && terms.paidBy !== "buyer";
  return { ...result, profit: missing && profit > 0 ? null : profit, unknown: missing ? "delivery" : null };
}

/** One product, as the option that comes out worst. */
export type ProfitRow = {
  productId: string; name: string; image: string | null; currency: string; digital: boolean;
  /** The option shown, when there are several. */
  option: string | null; options: number;
  price: number;
  /** Its price once the worst code is used, and what the creator earns on one. */
  salePrice: number; commission: number;
  /** Profit on one as things are today, and on one with every offer counted. Null when a cost isn't known. */
  before: number | null; after: number | null; margin: number | null;
  /** A delivery cost isn't known, so `after` is the most it could be. */
  atMost: boolean;
  problem: "loss" | "cost" | "delivery" | null;
  /** The code counted, when the merchant didn't choose it here. */
  code: string | null;
  /** An order that leaves less than one on its own. */
  worst: { quantity: number; profit: number; freeDelivery: boolean } | null;
  /** The smallest order of it that gets free delivery: what it leaves today, and with every offer counted. */
  free: { quantity: number; goods: number; before: number | null; profit: number | null } | null;
  /** A fixed discount worth this product's whole price or more. */
  covers: { amount: number; everywhere: boolean; code: string | null } | null;
};

/** An option whose cost, or whose delivery cost where that matters, isn't known. `terms`: who pays delivery on one. */
export type UncostedOption = { id: string; option: string | null; price: number; cost: number | null; shipping: number | null; terms: DeliveryTerms };
export type UncostedProduct = { productId: string; name: string; currency: string; options: UncostedOption[] };
/** Products a merchant is asked about at once. Margins lists every one. */
export const MOST_UNCOSTED = 25;

/** "PodStore doesn't know what Oak Tray costs you" and what follows from it. Empty when every cost is known. */
export function uncostedWarning(products: Pick<UncostedProduct, "name">[]) {
  if (!products.length) return "";
  const one = products.length === 1;
  return `PodStore doesn't know what ${someNames(products.map((product) => product.name))} ${one ? "costs" : "cost"} you, so it can't show your profit on ${one ? "it" : "them"} or warn you about a loss.`;
}

export type ProfitCheck = {
  rows: ProfitRow[]; losses: number; unknown: number; lowest: number | null;
  /** Offers counted that the merchant didn't choose here: "15% to a creator". */
  counted: string[];
  /** What the figures can't include, in plain words. */
  leavesOut: string[];
  /** What to ask the merchant for, where a cost isn't known. */
  uncosted?: UncostedProduct[];
};

export type OptionInput = { option: string | null; price: number; cost: number | null; shipping: number | null };
export type RowInput = {
  base: Pick<ProfitRow, "productId" | "name" | "image" | "currency" | "digital">;
  options: OptionInput[]; deals: readonly QuantityOffer[];
  /** Codes that could be used. With `alwaysCode`, the merchant is choosing the only one, so it is always used. */
  codes: CodeOffer[]; alwaysCode: boolean; commission: number;
  /** A free-shipping amount is what's being chosen, so the option shown is the one free delivery leaves least on. */
  goal?: boolean;
  /** Who pays delivery for goods worth this much, today and with the change being checked. */
  termsNow: (goods: number) => DeliveryTerms; terms: (goods: number) => DeliveryTerms;
};

const worse = (a: OrderProfit, b: OrderProfit) => (a.profit ?? Infinity) - (b.profit ?? Infinity) || a.goods - b.goods;

/** Certain losses first, then what isn't known, then the rest. */
const urgency = ({ problem }: Pick<ProfitRow, "problem">) => problem === "loss" ? 0 : problem === "cost" ? 1 : problem === "delivery" ? 2 : 3;

export function profitRow(input: RowInput): ProfitRow | null {
  const { base, deals } = input;
  const choices: (CodeOffer | null)[] = input.alwaysCode && input.codes.length ? input.codes : [null, ...input.codes];
  const rows = input.options.map((option): Omit<ProfitRow, keyof RowInput["base"] | "options"> => {
    const at = (quantity: number, code: CodeOffer | null) => orderProfit({ ...option, quantity, currency: base.currency, deals, code, commission: input.commission, terms: input.terms });
    const tries = choices.map((code) => ({ code, one: at(1, code) })).sort((a, b) => worse(a.one, b.one));
    const { code, one } = tries[0];
    const quantities = base.digital ? [1] : Array.from({ length: MOST_OF_ONE }, (_, index) => index + 1);
    const all = quantities.flatMap((quantity) => choices.map((entry) => ({ quantity, ...at(quantity, entry) })));
    const lowest = all.filter((entry) => entry.profit !== null).sort((a, b) => a.profit! - b.profit! || a.quantity - b.quantity)[0];
    const worst = lowest && lowest.quantity > 1 && (one.profit === null || lowest.profit! < one.profit) ? { quantity: lowest.quantity, profit: lowest.profit!, freeDelivery: lowest.freeDelivery } : null;
    const today = (quantity: number, terms = input.termsNow) => orderProfit({ ...option, quantity, currency: base.currency, deals, code: null, commission: 0, terms });
    const before = today(1).profit, first = all.find((entry) => entry.freeDelivery)?.quantity;
    const freed = first ? all.filter((entry) => entry.quantity === first).sort(worse)[0] : null;
    const free = first && freed ? { quantity: first, goods: today(first, input.terms).goods, before: today(first).profit, profit: freed.profit } : null;
    const loses = all.some((entry) => entry.profit !== null && entry.profit <= 0);
    const covering = input.codes.filter((entry) => !entry.percent_off && entry.currency === base.currency && (entry.amount_off ?? 0) >= option.price).sort((a, b) => Number(b.everywhere) - Number(a.everywhere) || b.amount_off! - a.amount_off!)[0];
    return {
      option: option.option, price: option.price, salePrice: one.goods, commission: one.commission, before, after: one.profit,
      margin: one.profit !== null && one.goods > 0 ? one.profit / one.goods : null, atMost: one.unknown === "delivery" && one.profit !== null,
      problem: option.cost === null ? "cost" : loses ? "loss" : all.some((entry) => entry.unknown === "delivery") ? "delivery" : null,
      code: code?.code ?? null, worst, free, covers: covering ? { amount: covering.amount_off!, everywhere: covering.everywhere, code: covering.code } : null,
    };
  });
  if (!rows.length) return null;
  // One line per product: an option with a problem first, then the one that leaves the least.
  const floor = (row: (typeof rows)[number]) => Math.min((input.goal && row.free ? row.free.profit : row.after) ?? Infinity, row.worst?.profit ?? Infinity);
  const shown = [...rows].sort((a, b) => urgency(a) - urgency(b) || (floor(a) < floor(b) ? -1 : floor(a) > floor(b) ? 1 : a.price - b.price))[0];
  return { ...base, ...shown, option: rows.length > 1 ? shown.option : null, options: rows.length, covers: rows.find((row) => row.covers)?.covers ?? null };
}

export function summarise(rows: ProfitRow[], counted: string[], leavesOut: string[]): ProfitCheck {
  const least = (row: ProfitRow) => row.after === null && !row.worst ? null : Math.min(row.after ?? Infinity, row.worst?.profit ?? Infinity);
  const known = rows.flatMap((row) => least(row) ?? []);
  return {
    rows: [...rows].sort((a, b) => urgency(a) - urgency(b) || (least(a) ?? -Infinity) - (least(b) ?? -Infinity)),
    losses: rows.filter((row) => row.problem === "loss").length, unknown: rows.filter((row) => row.problem === "cost" || row.problem === "delivery").length,
    lowest: known.length ? Math.min(...known) : null, counted, leavesOut,
  };
}

export const isRisky = (check: Pick<ProfitCheck, "losses" | "unknown" | "rows">) => check.losses > 0 || check.unknown > 0 || check.rows.some((row) => row.covers);

/** "Oak Tray, Linen Throw and 3 more" */
export function someNames(names: string[], most = 3) {
  const unique = [...new Set(names)], shown = unique.slice(0, most), rest = unique.length - shown.length;
  if (rest > 0) return `${shown.join(", ")} and ${rest} more`;
  return shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}` : shown[0] ?? "";
}

/** What the merchant should know before going ahead, naming the products. Empty when nothing is wrong. */
export function profitWarnings(check: Pick<ProfitCheck, "rows">): string[] {
  const of = (test: (row: ProfitRow) => boolean) => check.rows.filter(test), names = (rows: ProfitRow[]) => someNames(rows.map((row) => row.name));
  const loses = of((row) => row.problem === "loss" && !row.covers), cost = of((row) => row.problem === "cost"), delivery = of((row) => row.problem === "delivery");
  const free = of((row) => !!row.covers?.everywhere), alone = of((row) => !!row.covers && !row.covers.everywhere);
  const off = (rows: ProfitRow[]) => { const { covers, currency } = rows[0]; return `${covers!.code ? `${covers!.code} takes ${formatMoney(covers!.amount, currency)} off, which` : `${formatMoney(covers!.amount, currency)} off`}`; };
  return [
    ...(loses.length ? [`${names(loses)} could make nothing or lose money.`] : []),
    ...(free.length ? [`${off(free)} covers the whole price of ${names(free)}. An order could be free, and you'd still pay for anything you ship.`] : []),
    ...(alone.length ? [`${off(alone)} covers the whole price of ${names(alone)}. The bag refuses the code when nothing else is in it, but with another item it takes that price off in full.`] : []),
    ...(cost.length ? [`PodStore doesn't know what ${names(cost)} ${cost.length === 1 ? "costs" : "cost"} you, so ${cost.length === 1 ? "it" : "they"} could lose money too.`] : []),
    ...(delivery.length ? [`PodStore doesn't know what delivering ${names(delivery)} costs you, so ${delivery.length === 1 ? "it" : "they"} could lose money too.`] : []),
  ];
}

/** One product as the sums need it. `delivery`: who pays before any free-shipping amount; `freeFrom`: the amount shoppers have today. */
export type ProfitProduct = {
  base: RowInput["base"]; options: (OptionInput & { id: string })[]; deals: readonly QuantityOffer[]; codes: CodeOffer[];
  delivery: DeliveryTerms; freeFrom: number | null;
};
export type ProfitFacts = { products: ProfitProduct[]; commission: number; codes: { code: string; text: string }[] };

/** The whole check from facts already read. The merchant is choosing a free-shipping amount (`goal`), a code or a commission. */
export function checkFrom({ products, commission, codes }: ProfitFacts, choosing: { goal?: number; chosenCode?: boolean; chosenCommission?: boolean }): ProfitCheck {
  if (!products.length) return summarise([], [], []);
  const { goal } = choosing, used = new Set<string>();
  const from = (product: ProfitProduct, amount: number | null) => (goods: number): DeliveryTerms => amount !== null && goods >= amount ? { ...product.delivery, paidBy: "store" } : product.delivery;
  let freeDelivery = false, deliveryFee = false, stock = false;
  const rows = products.flatMap((product) => {
    const { digital } = product.base, now = from(product, product.freeFrom);
    const row = profitRow({ ...product, alwaysCode: !!choosing.chosenCode, goal: goal !== undefined, commission, termsNow: now, terms: goal === undefined || digital ? now : from(product, goal) });
    if (!row) return [];
    if (row.code) used.add(row.code);
    if (!digital) { stock = true; freeDelivery ||= product.freeFrom !== null; deliveryFee ||= product.options.some((option) => option.shipping === null); }
    return [row];
  });
  const amounts = [...new Set(products.flatMap((product) => product.freeFrom ?? []))];
  const counted = [
    ...codes.filter((code) => used.has(code.code)).slice(0, 3).map((code) => code.text),
    ...(!choosing.chosenCommission && commission ? [`${commission}% to a creator`] : []),
    ...(goal === undefined && freeDelivery ? [amounts.length === 1 ? `free US delivery from ${formatMoney(amounts[0], "usd")}` : "free US delivery over each store's amount"] : []),
  ];
  const leavesOut = [
    ...(stock ? ["Delivery is your supplier's saved US price for one item. Several items in one order, or another country, can cost more."] : []),
    ...(deliveryFee ? ["Some delivery prices aren't saved yet. Where the buyer pays the supplier's price, the card fee on it is left out."] : []),
    "Each line is an order of one product. Mixed bags, refunds, ads and sales tax aren't included.",
  ];
  const asked = new Map(rows.flatMap((row) => row.problem === "cost" || row.problem === "delivery" ? [[row.productId, row.problem] as const] : []));
  const uncosted = products.filter(({ base }) => !base.digital && asked.has(base.productId)).slice(0, MOST_UNCOSTED).map((product): UncostedProduct => ({
    productId: product.base.productId, name: product.base.name, currency: product.base.currency,
    options: product.options.filter((option) => option.cost === null || (asked.get(product.base.productId) === "delivery" && option.shipping === null))
      .map((option) => ({ ...option, terms: from(product, goal ?? product.freeFrom)(option.price) })),
  }));
  return { ...summarise(rows, counted, leavesOut), ...(uncosted.length ? { uncosted } : {}) };
}

/** A storefront's free-shipping amount, for the products in it as they are on screen. Null when one of them isn't among the facts. */
export function goalCheckFrom(facts: ProfitFacts, goal: number, productIds: readonly string[], digital: readonly string[]): ProfitCheck | null {
  const wanted = new Set(productIds), skip = new Set(digital), known = new Set(facts.products.map(({ base }) => base.productId));
  if (productIds.some((id) => !known.has(id) && !skip.has(id))) return null;
  return checkFrom({ ...facts, products: facts.products.filter(({ base }) => wanted.has(base.productId)) }, { goal });
}

export const describeCode = (code: Offer & { code: string }) => `${code.code} (${offerLabel(code)})`;
