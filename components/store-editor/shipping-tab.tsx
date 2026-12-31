"use client";
import { useState } from "react";
import { ArrowDown, ArrowUp, Info, Plus, Truck, X } from "lucide-react";
import { MAX_ACTIVE_RATES, MAX_RATES, moneyInput, parseMoney } from "@/lib/store-input";
import { InstallAppButton } from "@/components/apps-view";
import { APPS, type AppKey } from "@/lib/apps";
import { FREE_SHIPPING_MAX, FREE_SHIPPING_MIN } from "@/lib/free-shipping";
import { formatMoney } from "@/lib/store-config";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch, TextField } from "./fields";
import { effectiveRuleOf } from "@/lib/store-details";
import type { StoreDetails } from "@/lib/store-details";
import type { UsRule } from "@/lib/shipping-countries";
import { Inherited } from "./inherited";
import { RuleChoice, ruleOf } from "./policy-fields";
import { ProfitPanel } from "@/components/profit-check";
import { blankRate, variantInputs, withGivenCosts, type Draft, type ProfileDraft, type RateDraft } from "./draft";

type Props = {
  draft: Draft;
  update: (update: (draft: Draft) => Draft) => void;
  /** Installed apps; null when unknown. With them, a single-product store sets its free-shipping goal here. */
  apps?: readonly AppKey[] | null;
  /** A single-product store (not part of a storefront, whose bag has its own goal). */
  standalone?: boolean;
  /** The storefront and its details; its delivery rule applies unless this product sets its own. */
  storefront?: { id: string; details: StoreDetails } | null;
  /** The product being edited, for the profit left with free delivery. */
  productId?: string;
  /** The account's delivery rule, from Settings. */
  accountRule?: UsRule;
};

function rateLine(rate: RateDraft) {
  const amount = parseMoney(rate.amount);
  const days = rate.minDays === rate.maxDays ? `${rate.minDays} business days` : `${rate.minDays}–${rate.maxDays} business days`;
  return `${rate.name || "Unnamed rate"} · ${days} · ${amount === 0 ? "Free" : Number.isNaN(amount) ? "—" : formatMoney(amount, "usd")}`;
}

export function ShippingTab({ productId, draft, update, apps = null, standalone = false, storefront = null, accountRule = "rates" }: Props) {
  const own = !storefront || (draft.own ?? []).includes("shipping");
  const rule = effectiveRuleOf(own ? draft.usShipping : storefront?.details.shipping, accountRule);
  const setRule = (usShipping: UsRule | null) => update((current) => ({ ...current, usShipping }));
  const choice = <RuleChoice name="se-us-rule" value={rule} onChange={setRule} />;
  const profile = draft.profiles.find((entry) => entry.id === draft.shippingProfileId) ?? null;
  const setProfile = (change: (profile: ProfileDraft) => ProfileDraft) => update((current) => ({
    ...current, profiles: current.profiles.map((entry) => entry.id === current.shippingProfileId ? change(entry) : entry),
  }));
  const setRate = (id: string, patch: Partial<RateDraft>) => setProfile((current) => ({ ...current, rates: current.rates.map((rate) => rate.id === id ? { ...rate, ...patch } : rate) }));
  const usRates = profile?.rates.filter((rate) => rate.market === "US") ?? [];
  const activeCount = usRates.filter((rate) => rate.active).length;
  const move = (index: number, delta: number) => setProfile((current) => {
    const us = current.rates.filter((rate) => rate.market === "US");
    const other = current.rates.filter((rate) => rate.market !== "US");
    const [rate] = us.splice(index, 1); us.splice(index + delta, 0, rate);
    return { ...current, rates: [...us, ...other] };
  });
  const profileItems = draft.profiles.map((entry) => ({
    value: entry.id,
    label: `${entry.name || "Unnamed profile"}${entry.usedBy.length ? ` (also used by ${entry.usedBy.length})` : ""}`,
  }));
  const create = () => {
    const id = crypto.randomUUID();
    update((current) => ({
      ...current, shippingProfileId: id,
      profiles: [...current.profiles, { id, name: `${current.name || "Store"} shipping`.slice(0, 80), usedBy: [], rates: [{ ...blankRate(), name: "Standard delivery", amount: "", minDays: "", maxDays: "" }] }],
    }));
  };

  return <section className="workspace-panel form-panel">
    <div className="form-section-heading"><span className="step-number"><Truck size={15} aria-hidden /></span><div><h2>Shipping to the United States</h2><p>The options and delivery times buyers choose from at checkout. Your shipping policy is written from these.</p></div></div>
    {storefront ? <Inherited label="Who pays US delivery" summary={`${ruleOf(rule).label}. ${ruleOf(rule).text}`} own={own} storefrontId={storefront.id}
      onOwn={() => update((current) => ({ ...current, own: [...(current.own ?? []), "shipping"], usShipping: rule }))}
      onFollow={() => update((current) => ({ ...current, own: (current.own ?? []).filter((key) => key !== "shipping"), usShipping: storefront.details.shipping }))}>{choice}</Inherited>
      : <div className="se-field"><span className="se-label"><span className="se-label-text">Who pays US delivery</span></span>{choice}</div>}
    {rule !== "rates" && <p className="se-note"><Info size={15} aria-hidden /><span>{rule === "free"
      ? "Shoppers see free delivery with the times below. The prices below aren't charged."
      : "Shoppers pay the supplier's live price. The rates below are only used for items no supplier ships, and to show delivery times if the supplier can't be reached."}</span></p>}
    <div className="se-field">
      <span className="se-label"><label className="se-label-text" htmlFor="se-profile">Shipping profile</label></span>
      <div className="se-inline">
        <Select items={profileItems} value={draft.shippingProfileId ?? null} onValueChange={(next) => update((current) => ({ ...current, shippingProfileId: next ? String(next) : null }))}>
          <SelectTrigger id="se-profile" className="se-profile-trigger"><SelectValue placeholder="Choose a profile…" /></SelectTrigger>
          <SelectContent>{profileItems.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
        </Select>
        <button type="button" className="button secondary se-profile-new" onClick={create}><Plus size={15} aria-hidden />New profile</button>
      </div>
      <span className="field-help">Profiles can be shared, so stores that ship from the same supplier stay in step.</span>
    </div>

    {!profile ? <div className="se-empty"><Truck size={24} aria-hidden /><p>Choose a profile or create one. A store needs at least one active US rate before it can be published.</p></div> : <>
      {profile.usedBy.length > 0 && <p className="se-note"><Info size={15} aria-hidden /><span>Changes here also apply to {profile.usedBy.map((user) => user.name).join(", ")}.</span></p>}
      <TextField label="Profile name" required max={80} value={profile.name} onChange={(name) => setProfile((current) => ({ ...current, name }))} />
      <div className="se-field">
        <span className="se-label"><span className="se-label-text">Rates</span><span className="optional">{activeCount} of {MAX_ACTIVE_RATES} offered at checkout</span></span>
        <ol className="se-rates">
          {usRates.map((rate, index) => <li key={rate.id} className={rate.active ? "" : "is-off"}>
            <div className="se-rate-grid">
              <TextField label="Name" required max={80} value={rate.name} placeholder="Free tracked shipping" onChange={(name) => setRate(rate.id, { name })} />
              <TextField label="Price" prefix="$" inputMode="decimal" value={rate.amount} placeholder="0" help="0 for free" onChange={(amount) => setRate(rate.id, { amount })} />
              <TextField label="Fastest" type="number" inputMode="numeric" value={rate.minDays} help="business days" onChange={(minDays) => setRate(rate.id, { minDays })} />
              <TextField label="Slowest" type="number" inputMode="numeric" value={rate.maxDays} help="business days" onChange={(maxDays) => setRate(rate.id, { maxDays })} />
            </div>
            <div className="se-rate-foot">
              <span className="muted">{rateLine(rate)}</span>
              <span className="se-item-actions">
                <Switch compact label={`Offer ${rate.name || "this rate"}`} checked={rate.active} onChange={(active) => setRate(rate.id, { active })} />
                <button type="button" className="se-icon-button" disabled={index === 0} aria-label="Move rate up" onClick={() => move(index, -1)}><ArrowUp size={14} aria-hidden /></button>
                <button type="button" className="se-icon-button" disabled={index === usRates.length - 1} aria-label="Move rate down" onClick={() => move(index, 1)}><ArrowDown size={14} aria-hidden /></button>
                <button type="button" className="se-icon-button danger" aria-label={`Remove ${rate.name || "rate"}`} onClick={() => setProfile((current) => ({ ...current, rates: current.rates.filter((entry) => entry.id !== rate.id) }))}><X size={14} aria-hidden /></button>
              </span>
            </div>
          </li>)}
        </ol>
        {profile.rates.length < MAX_RATES && <button type="button" className="se-add" onClick={() => setProfile((current) => ({ ...current, rates: [...current.rates, { ...blankRate(), name: usRates.length ? "Express" : "Standard delivery", amount: "", minDays: "", maxDays: "" }] }))}><Plus size={14} aria-hidden />Add a rate</button>}
        {activeCount > MAX_ACTIVE_RATES && <p className="form-error" role="alert">Checkout can offer at most {MAX_ACTIVE_RATES} options. Switch some off.</p>}
      </div>
      <p className="field-help">Delivery times are counted from when an order ships. Your processing time (Policies tab) is added on top in the shipping policy and on the order confirmation. Be honest: buyers can see these before they pay.</p>
    </>}
    {standalone && <FreeShippingGoal draft={draft} update={update} locked={!!apps && !apps.includes("free_shipping")} productId={productId} />}
  </section>;
}

/** The Free-shipping goal app for a single-product store: free shipping once an order reaches an amount. */
function FreeShippingGoal({ draft, update, locked, productId }: { draft: Draft; update: Props["update"]; locked: boolean; productId?: string }) {
  const [text, setText] = useState(moneyInput(draft.page.freeShipping?.threshold));
  const cents = parseMoney(text);
  const invalid = !!text.trim() && (Number.isNaN(cents) || cents < FREE_SHIPPING_MIN || cents > FREE_SHIPPING_MAX);
  return <div className="se-field se-free-shipping">
    <h3>Free shipping over an amount</h3>
    {locked ? <div className="builder-app-offer">
      <p><strong>{APPS.free_shipping.name}</strong> is an app. {APPS.free_shipping.tagline}</p>
      <InstallAppButton app="free_shipping" />
    </div> : <>
      <TextField label="Free US shipping when an order reaches" optional prefix="$" inputMode="decimal" value={text} placeholder="50" invalid={invalid}
        help={invalid ? "Enter an amount from $1 to $10,000, or leave it empty." : "Buyers see it next to the price, and checkout makes your cheapest rate free once the order reaches it, before discount codes. Leave it empty for none."}
        onChange={(next) => {
          setText(next);
          const value = parseMoney(next);
          const valid = !Number.isNaN(value) && value >= FREE_SHIPPING_MIN && value <= FREE_SHIPPING_MAX;
          update((current) => {
            const page = { ...current.page };
            if (valid) page.freeShipping = { threshold: value };
            else delete page.freeShipping;
            return { ...current, page };
          });
        }} />
      {productId && draft.page.freeShipping && !invalid && <ProfitPanel kind="free-shipping" question={{ kind: "free-shipping", threshold: draft.page.freeShipping.threshold, productId, variants: variantInputs(draft).flatMap(({ id, price_amount, unit_cost, unit_cost_seen, supplier_shipping, supplier_shipping_seen }) => Number.isInteger(price_amount) ? [{ id, price_amount, unit_cost, unit_cost_seen, supplier_shipping, supplier_shipping_seen }] : []) }}
        keep={(costs) => update((current) => withGivenCosts(current, costs))} />}
    </>}
  </div>;
}
