"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, ChevronDown, LoaderCircle, RefreshCw, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { deliveryAsk, deliveryTextFailed, useDeliveryText } from "@/components/delivery-text";
import type { DeliveryCorrection } from "@/lib/delivery-text";
import { TextField } from "@/components/store-editor/fields";
import { PolicyFields, policySummary, RuleChoice, ruleOf, type PolicyGroupId } from "@/components/store-editor/policy-fields";
import { policiesDraft, policiesInput, type PoliciesDraft } from "@/components/store-editor/draft";
import { DETAIL_GROUPS } from "@/lib/store-details";
import { moneyInput, parseMoney } from "@/lib/store-input";
import type { UsRule } from "@/lib/shipping-countries";
import type { StoreDetailsData } from "@/lib/storefront-details";
import "@/app/admin/store-details.css";

type Delivery = { amount: string; minDays: string; maxDays: string };
type Form = { policies: PoliciesDraft; shipping: UsRule; delivery: Delivery };
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const whole = (value: string) => (/^\d{1,3}$/.test(value.trim()) ? Number(value) : null);

function formOf(data: StoreDetailsData): Form {
  return {
    policies: policiesDraft(data.details.policies), shipping: data.details.shipping ?? data.accountRule,
    delivery: data.delivery ? { amount: moneyInput(data.delivery.amount), minDays: String(data.delivery.minDays), maxDays: String(data.delivery.maxDays) } : { amount: "", minDays: "", maxDays: "" },
  };
}

/** A storefront's details, entered once and followed by its products. Saves on its own, straight away. */
export function StoreDetailsForm({ storefrontId, onSaved, compact = false }: { storefrontId: string; onSaved?: (data: StoreDetailsData) => void; compact?: boolean }) {
  const [data, setData] = useState<StoreDetailsData | null>(null), [form, setForm] = useState<Form | null>(null);
  const [problem, setProblem] = useState(""), [saving, setSaving] = useState(false), [open, setOpen] = useState<string[]>([]);

  const deliveryText = useDeliveryText();
  const take = useCallback((next: StoreDetailsData) => { setData(next); setForm(formOf(next)); }, []);
  const load = useCallback(async () => {
    setProblem("");
    try {
      const response = await fetch(`/api/admin/site/details?storefront=${storefrontId}`), next = await response.json();
      if (!response.ok) throw new Error(next.error);
      take(next);
      // The first visit opens what has to be answered; afterwards each part shows as one line.
      setOpen(next.complete ? [] : ["seller", "orders", "returns", "shipping"]);
    } catch (cause) { setProblem(cause instanceof Error && cause.message ? cause.message : "Your store details couldn't be loaded."); }
  }, [storefrontId, take]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the saved details once the step opens
  useEffect(() => { void load(); }, [load]);

  const dirty = useMemo(() => !!data && !!form && JSON.stringify(formOf(data)) !== JSON.stringify(form), [data, form]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  if (!data || !form) return problem
    ? <p className="form-error sd-load" role="alert">{problem} <button type="button" className="se-text-button" onClick={() => void load()}><RefreshCw size={13} aria-hidden />Try again</button></p>
    : <div className="sd-skeleton" role="status" aria-label="Loading your store details"><i /><i /><i /><i /></div>;

  const set = (patch: Partial<PoliciesDraft>) => setForm({ ...form, policies: { ...form.policies, ...patch } });
  const typed = form.delivery.amount.trim() || form.delivery.minDays.trim() || form.delivery.maxDays.trim();
  const differs = data.products.filter((product) => product.own.length);
  const following = data.products.length - data.products.filter((product) => product.own.length === 11).length;
  const missing = data.products.filter((product) => product.promises.length);

  async function save(corrections?: DeliveryCorrection[]): Promise<void> {
    if (!data || !form) return;
    setSaving(true); setProblem("");
    try {
      const before = formOf(data);
      const response = await fetch("/api/admin/site/details", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storefrontId, seen: data.seen, ...(corrections ? { deliveryText: { corrections } } : {}), policies: policiesInput(form.policies),
          // Left as it was, the account's own setting keeps applying.
          shipping: form.shipping === before.shipping ? data.details.shipping : form.shipping,
          ...(JSON.stringify(form.delivery) === JSON.stringify(before.delivery) ? {} : {
            delivery: typed ? { amount: parseMoney(form.delivery.amount), minDays: whole(form.delivery.minDays), maxDays: whole(form.delivery.maxDays) } : null,
          }),
        }),
      });
      const next = await response.json().catch(() => ({}));
      const texts = deliveryAsk(response.status, next);
      if (texts) { const agreed = await deliveryText.ask(texts); if (agreed) await save(agreed); return; }
      if (!response.ok) throw new Error(next.error || "Your store details couldn't be saved. Please try again.");
      take(next); onSaved?.(next);
      if (next.deliveryTextFailed) toast.warning(deliveryTextFailed(next.deliveryTextFailed), { duration: 12_000 });
      if (next.complete) setOpen([]);
      toast.success("Store details saved", { description: next.updated ? `${count(next.updated, "product")} updated.` : "Every product that follows them is up to date." });
    } catch (cause) {
      const text = cause instanceof Error ? cause.message : "Your store details couldn't be saved.";
      setProblem(text);
      toast.error("Store details not saved", { description: text, duration: 10000 });
    } finally { setSaving(false); }
  }

  const summary = (id: string) => id === "shipping"
    ? `${ruleOf(form.shipping).label}${data.delivery ? ` · yours: ${data.delivery.amount ? `$${moneyInput(data.delivery.amount)}` : "free"}, ${data.delivery.minDays}–${data.delivery.maxDays} business days` : ""}`
    : policySummary(id as PolicyGroupId, form.policies);

  return <div className={`sd-form${compact ? " is-compact" : ""}`}>
    {deliveryText.dialog}
    <div className="sd-groups">
      {DETAIL_GROUPS.map((group) => {
        const shown = open.includes(group.id);
        return <section key={group.id} className="sd-group">
          <button type="button" className="sd-toggle" aria-expanded={shown} onClick={() => setOpen((list) => shown ? list.filter((id) => id !== group.id) : [...list, group.id])}>
            <span><strong>{group.label}</strong>{!shown && <small>{summary(group.id)}</small>}</span>
            <ChevronDown size={16} aria-hidden />
          </button>
          {shown && <div className="sd-body">
            {group.id !== "shipping" ? <PolicyFields group={group.id} policies={form.policies} set={set} /> : <>
              <RuleChoice name={`sd-rule-${storefrontId}`} value={form.shipping} onChange={(shipping) => setForm({ ...form, shipping })} />
              <div className="sd-delivery">
                <h4>Products you ship yourself</h4>
                <p className="field-help">New products start with this price and time. Leave it empty if CJ or Printful ships everything: those products use the supplier&apos;s own price and time.</p>
                <div className="se-grid-3">
                  <TextField label="Price" prefix="$" inputMode="decimal" value={form.delivery.amount} placeholder="4.95" help="0 for free" onChange={(amount) => setForm({ ...form, delivery: { ...form.delivery, amount } })} />
                  <TextField label="Fastest" type="number" inputMode="numeric" value={form.delivery.minDays} help="business days" onChange={(minDays) => setForm({ ...form, delivery: { ...form.delivery, minDays } })} />
                  <TextField label="Slowest" type="number" inputMode="numeric" value={form.delivery.maxDays} help="business days" onChange={(maxDays) => setForm({ ...form, delivery: { ...form.delivery, maxDays } })} />
                </div>
              </div>
            </>}
          </div>}
        </section>;
      })}
    </div>

    {problem && <p className="form-error" role="alert">{problem}</p>}
    <div className="sd-save">
      <button type="button" className="button primary" disabled={saving || (!dirty && data.complete)} onClick={() => void save()}>
        {saving ? <LoaderCircle size={15} className="spin" aria-hidden /> : <Check size={15} aria-hidden />}
        {saving ? "Saving…" : !dirty && data.complete ? "Saved" : following ? `Save and update ${count(following, "product")}` : "Save store details"}
      </button>
      <small>{data.products.some((product) => product.live) ? "Live products change straight away." : "Every product you add starts with these."}</small>
    </div>

    {!compact && differs.length > 0 && <div className="sd-list">
      <h3>Products with their own</h3>
      <ul>{differs.map((product) => <li key={product.id}>
        <span><strong>{product.name}</strong><small>{DETAIL_GROUPS.filter((group) => group.keys.some((key) => (product.own as string[]).includes(key))).map((group) => group.label).join(", ")}</small></span>
        <Link className="se-text-button" href={`/admin/products/${product.id}#policies`}>Open<ArrowUpRight size={13} aria-hidden /></Link>
      </li>)}</ul>
    </div>}
    {!compact && missing.length > 0 && <div className="sd-list is-warning">
      <h3><TriangleAlert size={14} aria-hidden />Wording that no longer matches</h3>
      <p className="field-help">These pages say something your details don&apos;t. PodStore never rewrites your pages without asking, so open each one to change it.</p>
      <ul>{missing.map((product) => <li key={product.id}>
        <span><strong>{product.name}</strong><small>{product.promises.slice(0, 2).map((text) => `“${text}”`).join(" ")}</small></span>
        <Link className="se-text-button" href={`/admin/products/${product.id}#page`}>Fix<ArrowUpRight size={13} aria-hidden /></Link>
      </li>)}</ul>
    </div>}
  </div>;
}
