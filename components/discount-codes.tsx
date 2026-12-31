"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { PromotionHeader } from "./promotion-header";
import { Details, MoreActions } from "./marketing-actions";
import { Globe, Store, Copy, Plus, TicketPercent, X } from "lucide-react";
import { RecordList, StateChip } from "@/components/record-list";
import { CODE_STATES, type RecordFacts, type RecordView } from "@/lib/record-list";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatMoney } from "@/lib/store-config";
import type { DiscountCodeRow } from "@/lib/discount-codes";
import type { SaleShop } from "@/lib/sale-shops";
import { profitAsk, ProfitPanel, useProfitConfirm, type ProfitAnswer, type ProfitAsk } from "@/components/profit-check";
import { whatIsOnSale, type SaleScope } from "@/lib/sales-shared";
import Link from "next/link";

const KINDS = [{ value: "percent", label: "Percentage off" }, { value: "amount", label: "Fixed amount off" }];
const CURRENCIES = [{ value: "usd", label: "USD ($)" }, { value: "gbp", label: "GBP (£)" }];

// Mirrors lib/discount-codes.ts normalizeCode, so the preview matches what gets saved.
const clean = (value: string) => value.toUpperCase().replace(/[\s_]+/g, "").replace(/[^A-Z0-9-]/g, "").replace(/-+/g, "-").replace(/^-|-$/g, "");

function describe(code: Pick<DiscountCodeRow, "percent_off" | "amount_off" | "currency">) {
  return code.percent_off ? `${code.percent_off}% off` : `${formatMoney(code.amount_off ?? 0, code.currency ?? "usd")} off`;
}
function ends(code: DiscountCodeRow) {
  if (!code.expires_at) return "No end date";
  const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(code.expires_at));
  return code.state === "Stopped" ? "Stopped early" : day;
}
const facts = (code: DiscountCodeRow): RecordFacts => ({
  state: code.state, name: code.code, text: [code.label, describe(code)], storefrontId: code.scope === "all" ? null : code.storefront_id, createdAt: code.created_at,
  endsAt: code.expires_at, orders: code.stats.orders, revenue: code.stats.revenue, currency: code.stats.currency,
});
/** A code that's finished can't be switched back on, so it has no button. */
const finished = (code: DiscountCodeRow) => code.state === "Expired" || code.state === "Used up";

class HeldBack extends Error { constructor(readonly ask: ProfitAsk) { super(ask.message); } }
async function call(body: Record<string, unknown>) {
  const response = await fetch("/api/admin/discounts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  const ask = profitAsk(response.status, data);
  if (ask) throw new HeldBack(ask);
  if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

/** The Discount codes page (/admin/discounts): make a code for a video or promotion, and see what it earns. */
export function DiscountCodes({ codes, shops, thankYouCodeId, view }: { codes: DiscountCodeRow[]; shops: SaleShop[]; thankYouCodeId: string | null; view: RecordView }) {
  const router = useRouter();
  // The form waits behind its button once there are codes, so a long list is the first thing on the page.
  const [adding, setAdding] = useState(false);
  const [detail, setDetail] = useState<DiscountCodeRow | null>(null);
  const [preview, setPreview] = useState(false);
  const [code, setCode] = useState("");
  const [kind, setKind] = useState("percent");
  const [value, setValue] = useState("10");
  const [currency, setCurrency] = useState("usd");
  const [maxRedemptions, setMaxRedemptions] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [label, setLabel] = useState("");
  // "all", "storefront:<id>", "collection:<storefront>:<id>" or "product:<storefront>:<id>": one choice, so nothing can disagree.
  // Starts on one store: a code that works everywhere is a choice to make, not one to miss.
  const [worksOn, setWorksOn] = useState(() => { const first = shops.find((shop) => shop.id === view.store) ?? shops.find((shop) => shop.published) ?? shops[0]; return first ? `storefront:${first.id}` : "all"; });
  const places = [...shops.flatMap((shop) => [
    { value: `storefront:${shop.id}`, label: `Everything in ${shop.name}` },
    ...shop.collections.map((entry) => ({ value: `collection:${shop.id}:${entry.id}`, label: `${entry.name} collection · ${shop.name}` })),
    ...shop.products.map((entry) => ({ value: `product:${shop.id}:${entry.id}`, label: `${entry.name} · ${shop.name}` })),
  ]), { value: "all", label: "Everything in every store" }];
  const [scope, storefrontId, targetId] = worksOn.split(":");
  const where = (entry: DiscountCodeRow) => {
    if (!entry.scope || entry.scope === "all") return "Every product in every store";
    const shop = shops.find((row) => row.id === entry.storefront_id);
    const what = whatIsOnSale({ scope: entry.scope as SaleScope, collection_id: entry.collection_id, product_ids: entry.product_ids }, shop?.collections ?? [], shop?.products ?? []);
    return `${what.replace(/^./, (letter) => letter.toUpperCase())} in ${shop?.name ?? "a storefront"}`;
  };
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [thankYou, setThankYou] = useState(thankYouCodeId ?? "none");
  const thankYouItems = [{ value: "none", label: "Don't show a code" }, ...codes.filter((entry) => entry.usable && (entry.scope ?? "all") === "all").map((entry) => ({ value: entry.id, label: `${entry.code} (${describe(entry)})` }))];
  const saveThankYou = async (next: string) => {
    setPending("offer");
    try {
      await call({ action: "thank-you", id: next === "none" ? null : next });
      toast.success(next === "none" ? "Thank-you pages show no code" : "Code added to thank-you pages", { description: next === "none" ? undefined : "Buyers see it right after paying, as a reason to come back." });
      router.refresh();
    } catch (failure) { toast.error((failure as Error).message); setThankYou(thankYouCodeId ?? "none"); }
    setPending(null);
  };

  const normalized = clean(code);
  const taken = codes.some((entry) => entry.code === normalized);
  const problem = !code ? null : normalized.length < 3 ? "Use at least 3 letters or numbers." : normalized.length > 24 ? "Keep it to 24 characters or fewer." : taken ? `${normalized} already exists.` : null;
  const amount = Number(value);
  const valueProblem = kind === "percent" ? (!Number.isInteger(amount) || amount < 1 || amount > 90 ? "From 1 to 90." : null) : (!(amount > 0) || amount > 1000 ? "Between 0.01 and 1,000." : null);
  const today = new Date().toISOString().slice(0, 10);

  const offer = { kind, value: amount, currency, scope: scope === "product" ? "products" : scope, ...(scope === "all" ? {} : { storefrontId }), ...(scope === "collection" ? { collectionId: targetId } : scope === "product" ? { productIds: [targetId] } : {}) };
  const confirm = useProfitConfirm("code");
  /** Sends it, and when the server holds it back over the profit left, asks before sending it again. */
  const send = async (body: Record<string, unknown>, title: string, go: string) => {
    // Once costs were given, it's checked again with them.
    for (let answer: ProfitAnswer = "recheck"; ;) {
      try { await call(answer === "go" ? { ...body, acknowledged: true } : body); return true; } catch (failure) {
        if (!(failure instanceof HeldBack)) throw failure;
        answer = await confirm.ask(failure.ask, title, go);
        if (!answer) return false;
      }
    }
  };

  const create = async () => {
    if (!normalized || problem || valueProblem) return;
    setPending("create"); setError("");
    try {
      if (!(await send({ action: "create", code: normalized, ...offer, maxRedemptions: maxRedemptions || null, expiresAt: expiresAt || null, label }, `Create ${normalized}?`, "Create it anyway"))) { setPending(null); return; }
      toast.success(`${normalized} is live`, { description: scope === "all" ? "Shoppers can type it at checkout now." : "Shoppers type it in the bag, and only there." });
      setCode(""); setLabel(""); setMaxRedemptions(""); setExpiresAt(""); setAdding(false); router.refresh();
    } catch (failure) { setError((failure as Error).message); }
    setPending(null);
  };
  const toggle = async (entry: DiscountCodeRow) => {
    setPending(entry.id);
    try {
      if (!(await send({ action: "active", id: entry.id, active: !entry.active }, `Resume ${entry.code}?`, "Resume it anyway"))) { setPending(null); return; }
      toast.success(entry.active ? `${entry.code} paused` : `${entry.code} is live again`);
      router.refresh();
    } catch (failure) { toast.error((failure as Error).message); }
    setPending(null);
  };
  const copy = async (entry: DiscountCodeRow) => {
    try { await navigator.clipboard.writeText(entry.code); toast.success("Code copied", { description: entry.code }); }
    catch { toast.error("Couldn't copy. Select the code and copy it instead."); }
  };

  return <>
    <PromotionHeader hasStores={!!shops.length} create={() => { setAdding(true); document.getElementById("dc-create-title")?.scrollIntoView({block:"center"}); }}/>
    {adding && <section className="workspace-panel form-panel sl-create" aria-labelledby="dc-create-title">
      <div className="sl-create-head dc-create-head"><div><h2 id="dc-create-title">New discount code</h2><p>Say it in a video or caption. One code works per order.</p></div><button type="button" className="sl-icon" aria-label="Close the new code form" onClick={() => setAdding(false)}><X size={16} aria-hidden /></button></div>
      <div className="sl-grid">
        <label className="sl-field">
          <span className="sl-label">Code</span>
          <input autoFocus value={code} onChange={(event) => setCode(event.target.value)} onBlur={() => setCode(normalized)} placeholder="TIKTOK10" maxLength={30} autoCapitalize="characters" autoCorrect="off" spellCheck={false} aria-invalid={!!problem} aria-describedby="dc-code-help" />
          <small id="dc-code-help" className={`sl-hint${problem ? " is-error" : ""}`}>{problem ?? "Short and easy to say. Shoppers can type it in any case."}</small>
        </label>
        <div className="sl-field">
          <span className="sl-label" id="dc-kind-label">Discount</span>
          <Select items={KINDS} value={kind} onValueChange={(next) => { if (next !== null) { setKind(String(next)); setValue(next === "percent" ? "10" : "5"); } }}>
            <SelectTrigger aria-labelledby="dc-kind-label" className="sl-trigger"><SelectValue /></SelectTrigger>
            <SelectContent>{KINDS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <label className="sl-field">
          <span className="sl-label">{kind === "percent" ? "Percent off" : "Amount off"}</span>
          <input type="number" inputMode="decimal" min={kind === "percent" ? 1 : 0.01} max={kind === "percent" ? 90 : 1000} step={kind === "percent" ? 1 : 0.01} value={value} onChange={(event) => setValue(event.target.value)} aria-invalid={!!valueProblem} aria-describedby="dc-value-help" />
          <small id="dc-value-help" className={`sl-hint${valueProblem ? " is-error" : ""}`}>{valueProblem ?? (kind === "percent" ? "Of the order before shipping." : "Taken off the order before shipping.")}</small>
        </label>
        {kind === "amount" && <div className="sl-field">
          <span className="sl-label" id="dc-currency-label">Currency</span>
          <Select items={CURRENCIES} value={currency} onValueChange={(next) => { if (next !== null) setCurrency(String(next)); }}>
            <SelectTrigger aria-labelledby="dc-currency-label" className="sl-trigger"><SelectValue /></SelectTrigger>
            <SelectContent>{CURRENCIES.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
          </Select>
          <small className="sl-hint">Only applies to orders in this currency.</small>
        </div>}
        {shops.length > 0 && <div className="sl-field">
          <span className="sl-label" id="dc-where-label">Works on</span>
          <Select items={places} value={worksOn} onValueChange={(next) => { if (next !== null) setWorksOn(String(next)); }}>
            <SelectTrigger aria-labelledby="dc-where-label" className="sl-trigger"><SelectValue /></SelectTrigger>
            <SelectContent className="sl-choices">{places.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
          </Select>
          <small className="sl-hint">{scope === "all" ? "Typed in the bag or on the payment page, in any of your stores." : "Typed in that storefront's bag. Your other stores refuse it."}</small>
        </div>}
        <label className="sl-field">
          <span className="sl-label">Total uses <span className="optional">optional</span></span>
          <input type="number" inputMode="numeric" min={1} step={1} value={maxRedemptions} onChange={(event) => setMaxRedemptions(event.target.value)} placeholder="Unlimited" />
        </label>
        <label className="sl-field">
          <span className="sl-label">Last day <span className="optional">optional</span></span>
          <input type="date" min={today} value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} />
        </label>
        <label className="sl-field">
          <span className="sl-label">Note <span className="optional">optional</span></span>
          <input value={label} onChange={(event) => setLabel(event.target.value)} placeholder="e.g. Launch video, 20 Nov" maxLength={80} />
        </label>
      </div>
      <ProfitPanel kind="code" question={valueProblem ? null : { kind: "code", offer }} waiting="Enter the discount to see it." />
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="button" className="button primary" onClick={create} disabled={!normalized || !!problem || !!valueProblem || pending === "create"}><Plus size={16} />{pending === "create" ? "Creating…" : normalized ? `Create ${normalized}` : "Create code"}</button>
    </section>}

    <section className="workspace-panel mk-panel">
      {codes.length ? <RecordList rows={codes} facts={facts} states={CODE_STATES} always={["Live", "Paused", "Stopped", "Expired"]} stores={shops} initial={view} noun={{ one: "code", many: "codes" }} searchLabel="Search codes or notes">
        {(rows) => <div className="table-scroll"><table className="sl-table rl-table">
          <thead><tr><th>Code</th><th>Store</th><th>Discount</th><th>Status</th><th>Uses</th><th>End date</th><th>Action</th></tr></thead>
          <tbody>{rows.map(entry => <tr key={entry.id}>
            <td><button className="sl-copy" onClick={() => copy(entry)} title="Copy code"><b>{entry.code}</b><Copy size={15}/></button>
              <small>{[entry.label, entry.livemode ? null : "Test mode"].filter(Boolean).join(" · ")}</small></td>
            <td data-label="Store">{!entry.scope || entry.scope === "all" ? <span className="mk-tag"><Globe size={15}/>All stores</span> : <span className="mk-shop"><Store size={15}/>{shops.find(shop => shop.id === entry.storefront_id)?.name ?? "Storefront"}</span>}</td>
            <td data-label="Discount"><strong>{describe(entry)}</strong></td>
            <td className="is-state"><StateChip state={entry.state}/></td>
            <td data-label="Uses">{entry.stats.orders}{entry.max_redemptions ? " / " + entry.max_redemptions : ""}</td>
            <td data-label="End date">{ends(entry)}</td>
            <td className="sl-actions">
              {entry.sale_id ? <Link className="mk-link" href={`/admin/discounts/sale/${entry.sale_id}`}>View details</Link>
                : finished(entry) ? <button className="mk-link" onClick={() => setDetail(entry)}>View details</button>
                : <button className="button secondary small" onClick={() => toggle(entry)} disabled={!!pending}>{entry.active ? "Pause" : "Resume"}</button>}
              <MoreActions name={entry.code} items={{"Code details": () => setDetail(entry), "Copy code": () => copy(entry)}}/>
            </td>
          </tr>)}</tbody>
        </table></div>}
      </RecordList>
        : <div className="empty-state"><TicketPercent size={28} /><h3>Create your first discount code</h3></div>}
    </section>
    {confirm.dialog}
    {detail && <Details title={detail.code} close={() => setDetail(null)}>
      <p>{describe(detail)} · {where(detail)}</p><p>{detail.label}</p>
      <p>{detail.stats.orders} paid orders</p>
      {detail.stats.currency && <><p>Revenue after refunds · {formatMoney(detail.stats.revenue,detail.stats.currency)}</p><p>Discounts · {formatMoney(detail.stats.discounted,detail.stats.currency)}</p></>}
    </Details>}
    {codes.length > 0 && <section className="workspace-panel form-panel sl-create" aria-labelledby="dc-ty-title">
      <div className="sl-create-head"><h2 id="dc-ty-title">Thank you page offer</h2><p>Choose the offer shown after checkout across all stores.</p></div>
      <div className="mk-offer">
        <div className="sl-field"><span className="sl-label">Store</span><span className="mk-shop"><Store size={16}/>All stores</span></div>
        <div className="sl-field"><span className="sl-label" id="dc-ty-label">Offer</span>
          <Select items={thankYouItems} value={thankYou} onValueChange={next => { if (next) setThankYou(String(next)); }}>
            <SelectTrigger aria-labelledby="dc-ty-label" className="sl-trigger" disabled={!!pending}><SelectValue placeholder="Unavailable code"/></SelectTrigger>
            <SelectContent>{thankYouItems.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <button className="button primary" disabled={!!pending || thankYou === (thankYouCodeId ?? "none") || !thankYouItems.some(i => i.value === thankYou)} onClick={() => saveThankYou(thankYou)}>Save offer</button>
        <button className="mk-link" disabled={!thankYouItems.some(i => i.value === thankYou && thankYou !== "none")} onClick={() => setPreview(true)}>Preview</button>
      </div>
      <small className="sl-hint">Only active codes valid in every store can be shown.</small>
      {preview && <Details title="Thank you for your order" close={() => setPreview(false)}><p>On your next order, use {thankYouItems.find(i => i.value === thankYou)?.label}</p></Details>}
    </section>}
  </>;
}
