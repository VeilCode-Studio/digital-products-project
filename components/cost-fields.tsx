"use client";
import { useId, useState } from "react";
import { formatMoney } from "@/lib/store-config";
import { moneyInput, parseMoney } from "@/lib/store-input";
import { keepLine } from "@/lib/unit-margin";
import type { UncostedOption, UncostedProduct } from "@/lib/profit-shared";

// Asks what a product costs the merchant, wherever that is missing: in the profit table and before publishing.
// Options of one product usually cost the same, so they're asked for once unless the merchant splits them.

/** Dollars as typed, by option id, or by product id while its options share one cost. */
export type TypedCosts = Record<string, { cost?: string; shipping?: string }>;
export type TypedCost = { id: string; cost: string; shipping: string };

const filled = (text?: string) => !!text?.trim();
export const anyTyped = (typed: TypedCosts) => Object.values(typed).some((entry) => filled(entry.cost) || filled(entry.shipping));
export const badCosts = (typed: TypedCosts) => Object.values(typed).some((entry) => [entry.cost, entry.shipping].some((text) => filled(text) && Number.isNaN(parseMoney(text!))));
/** One entry for each option something was typed for, as plain dollars. What's left empty is left alone. */
export function costEntries(products: UncostedProduct[], typed: TypedCosts): TypedCost[] {
  const plain = (text?: string) => filled(text) ? moneyInput(parseMoney(text!)) : "";
  return products.flatMap((product) => product.options.flatMap((option) => {
    const entry = typed[option.id] ?? typed[product.productId], cost = plain(entry?.cost), shipping = plain(entry?.shipping);
    return cost || shipping ? [{ id: option.id, cost, shipping }] : [];
  }));
}
export async function saveCosts(entries: TypedCost[]) {
  const response = await fetch("/api/admin/margins", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "costs", costs: entries.map((entry) => ({ variantId: entry.id, unitCost: entry.cost, supplierShipping: entry.shipping })) }) })
    .catch(() => { throw new Error("You seem to be offline. Check your connection and try again."); });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "The costs couldn't be saved. Please try again.");
}

function Money({ label, value, placeholder, onChange }: { label: string; value: string; placeholder?: string; onChange: (value: string) => void }) {
  const id = useId();
  return <div className="cf-money"><label htmlFor={id}>{label}</label>
    <div className="input-prefix"><span>$</span><input id={id} inputMode="decimal" autoComplete="off" maxLength={12} placeholder={placeholder} value={value} aria-invalid={(filled(value) && Number.isNaN(parseMoney(value))) || undefined} onChange={(event) => onChange(event.target.value)} /></div></div>;
}

function Line({ title, note, option, currency, entry, onChange }: {
  title: string; note?: string; option: UncostedOption; currency: string; entry: { cost?: string; shipping?: string }; onChange: (entry: { cost?: string; shipping?: string }) => void;
}) {
  const typed = (text: string | undefined, saved: number | null) => filled(text) ? parseMoney(text!) : saved;
  const keep = filled(entry.cost) || filled(entry.shipping) ? keepLine(option.price, typed(entry.cost, option.cost), typed(entry.shipping, option.shipping), option.terms, (cents) => formatMoney(cents, currency)) : null;
  return <div className="cf-line">
    <div className="cf-name"><strong>{title}</strong><small>{note ?? `Sells for ${formatMoney(option.price, currency)}`}</small></div>
    <div className="cf-inputs">
      <Money label="Your cost" value={entry.cost ?? ""} placeholder={option.cost === null ? "12.50" : moneyInput(option.cost)} onChange={(cost) => onChange({ ...entry, cost })} />
      <Money label="Supplier shipping" value={entry.shipping ?? ""} placeholder={option.shipping === null ? "4.20" : moneyInput(option.shipping)} onChange={(shipping) => onChange({ ...entry, shipping })} />
    </div>
    {keep && <p className={`cf-keep is-${keep.tone}`} aria-live="polite">{keep.text}</p>}
  </div>;
}

export function CostFields({ products, typed, onChange }: { products: UncostedProduct[]; typed: TypedCosts; onChange: (typed: TypedCosts) => void }) {
  const [split, setSplit] = useState<string[]>([]);
  const set = (key: string, entry: { cost?: string; shipping?: string }) => onChange({ ...typed, [key]: entry });
  return <div className="cf-list">{products.map((product) => {
    const { options, currency } = product, apart = split.includes(product.productId);
    if (options.length === 1) return <Line key={product.productId} title={options[0].option ? `${product.name}, ${options[0].option}` : product.name} option={options[0]} currency={currency} entry={typed[options[0].id] ?? {}} onChange={(entry) => set(options[0].id, entry)} />;
    // The cheapest one, so the figure shown is the least they'd keep on any of them.
    const lowest = options.reduce((least, option) => (option.price < least.price ? option : least)), highest = Math.max(...options.map((option) => option.price));
    const shared = typed[product.productId] ?? {};
    return <div key={product.productId} className="cf-product">
      {!apart ? <Line title={product.name} option={lowest} currency={currency} entry={shared} onChange={(entry) => set(product.productId, entry)}
        note={`${options.length} options, ${lowest.price === highest ? formatMoney(highest, currency) : `from ${formatMoney(lowest.price, currency)}`}. Your cost goes on every one.`} />
        : <><strong className="cf-title">{product.name}</strong>{options.map((option) => <Line key={option.id} title={option.option ?? "Your product"} option={option} currency={currency} entry={typed[option.id] ?? {}} onChange={(entry) => set(option.id, entry)} />)}</>}
      {!apart && <button type="button" className="pc-more" onClick={() => {
        setSplit([...split, product.productId]);
        // What was typed for all of them is where each one starts.
        const rest = { ...typed }; delete rest[product.productId];
        onChange({ ...rest, ...(filled(shared.cost) || filled(shared.shipping) ? Object.fromEntries(options.map((option) => [option.id, shared])) : {}) });
      }}>Their costs differ</button>}
    </div>;
  })}</div>;
}
