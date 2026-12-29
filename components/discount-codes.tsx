"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Copy, Plus, TicketPercent, X } from "lucide-react";
import { RecordList, StateChip } from "@/components/record-list";
import { CODE_STATES, type RecordFacts, type RecordView } from "@/lib/record-list";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatMoney } from "@/lib/store-config";
import type { DiscountCodeRow } from "@/lib/discount-codes";
import type { SaleShop } from "@/lib/sale-shops";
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
  return `${code.state === "Expired" ? "Ended" : code.state === "Stopped" ? "Was to end" : "Ends"} ${day}`;
}
const facts = (code: DiscountCodeRow): RecordFacts => ({
  state: code.state, name: code.code, text: [code.label, describe(code)], storefrontId: code.scope === "all" ? null : code.storefront_id, createdAt: code.created_at,
  endsAt: code.expires_at, orders: code.stats.orders, revenue: code.stats.revenue, currency: code.stats.currency,
});
/** A code that's finished can't be switched back on, so it has no button. */
const finished = (code: DiscountCodeRow) => code.state === "Expired" || code.state === "Used up";

async function call(body: Record<string, unknown>) {
  const response = await fetch("/api/admin/discounts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

/** The Discount codes page (/admin/discounts): make a code for a video or promotion, and see what it earns. */
export function DiscountCodes({ codes, shops, thankYouCodeId, view }: { codes: DiscountCodeRow[]; shops: SaleShop[]; thankYouCodeId: string | null; view: RecordView }) {
  const router = useRouter();
  // The form waits behind its button once there are codes, so a long list is the first thing on the page.
  const [adding, setAdding] = useState(!codes.length);
  const [code, setCode] = useState("");
  const [kind, setKind] = useState("percent");
  const [value, setValue] = useState("10");
  const [currency, setCurrency] = useState("usd");
  const [maxRedemptions, setMaxRedemptions] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [label, setLabel] = useState("");
  // "all", "storefront:<id>", "collection:<storefront>:<id>" or "product:<storefront>:<id>": one choice, so nothing can disagree.
  const [worksOn, setWorksOn] = useState("all");
  const places = [{ value: "all", label: "Everything in every store" }, ...shops.flatMap((shop) => [
    { value: `storefront:${shop.id}`, label: `Everything in ${shop.name}` },
    ...shop.collections.map((entry) => ({ value: `collection:${shop.id}:${entry.id}`, label: `${entry.name} collection · ${shop.name}` })),
    ...shop.products.map((entry) => ({ value: `product:${shop.id}:${entry.id}`, label: `${entry.name} · ${shop.name}` })),
  ])];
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
    setThankYou(next);
    try {
      await call({ action: "thank-you", id: next === "none" ? null : next });
      toast.success(next === "none" ? "Thank-you pages show no code" : "Code added to thank-you pages", { description: next === "none" ? undefined : "Buyers see it right after paying, as a reason to come back." });
      router.refresh();
    } catch (failure) { toast.error((failure as Error).message); setThankYou(thankYouCodeId ?? "none"); }
  };

  const normalized = clean(code);
  const taken = codes.some((entry) => entry.code === normalized);
  const problem = !code ? null : normalized.length < 3 ? "Use at least 3 letters or numbers." : normalized.length > 24 ? "Keep it to 24 characters or fewer." : taken ? `${normalized} already exists.` : null;
  const amount = Number(value);
  const valueProblem = kind === "percent" ? (!Number.isInteger(amount) || amount < 1 || amount > 90 ? "From 1 to 90." : null) : (!(amount > 0) || amount > 1000 ? "Between 0.01 and 1,000." : null);
  const today = new Date().toISOString().slice(0, 10);

  const create = async () => {
    if (!normalized || problem || valueProblem) return;
    setPending("create"); setError("");
    try {
      await call({ action: "create", code: normalized, kind, value: amount, currency, maxRedemptions: maxRedemptions || null, expiresAt: expiresAt || null, label,
        scope: scope === "product" ? "products" : scope, ...(scope === "all" ? {} : { storefrontId }), ...(scope === "collection" ? { collectionId: targetId } : scope === "product" ? { productIds: [targetId] } : {}) });
      toast.success(`${normalized} is live`, { description: scope === "all" ? "Shoppers can type it at checkout now." : "Shoppers type it in the bag, and only there." });
      setCode(""); setLabel(""); setMaxRedemptions(""); setExpiresAt(""); setAdding(false); router.refresh();
    } catch (failure) { setError((failure as Error).message); }
    setPending(null);
  };
  const toggle = async (entry: DiscountCodeRow) => {
    setPending(entry.id);
    try {
      await call({ action: "active", id: entry.id, active: !entry.active });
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
    {adding && <section className="workspace-panel form-panel sl-create" aria-labelledby="dc-create-title">
      <div className="sl-create-head dc-create-head"><div><h2 id="dc-create-title">New discount code</h2><p>Say it in a video or caption. One code works per order.</p></div>{codes.length > 0 && <button type="button" className="sl-icon" aria-label="Close the new code form" onClick={() => setAdding(false)}><X size={16} aria-hidden /></button>}</div>
      <div className="sl-grid">
        <label className="sl-field">
          <span className="sl-label">Code</span>
          <input autoFocus={codes.length > 0} value={code} onChange={(event) => setCode(event.target.value)} onBlur={() => setCode(normalized)} placeholder="TIKTOK10" maxLength={30} autoCapitalize="characters" autoCorrect="off" spellCheck={false} aria-invalid={!!problem} aria-describedby="dc-code-help" />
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
          <small className="sl-hint">{scope === "all" ? "Typed on the payment page." : "Typed in that storefront's bag. Your other stores refuse it."}</small>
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
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="button" className="button primary" onClick={create} disabled={!normalized || !!problem || !!valueProblem || pending === "create"}><Plus size={16} />{pending === "create" ? "Creating…" : normalized ? `Create ${normalized}` : "Create code"}</button>
    </section>}

    <section className="workspace-panel">
      <div className="panel-heading"><h2>Your codes <span className="count">{codes.length}</span></h2>{codes.length > 0 && !adding && <button type="button" className="button secondary small" onClick={() => setAdding(true)}><Plus size={15} aria-hidden />New code</button>}</div>
      {codes.length ? <RecordList rows={codes} facts={facts} states={CODE_STATES} always={["Live", "Paused", "Stopped", "Expired"]} stores={shops} initial={view} noun={{ one: "code", many: "codes" }} searchLabel="Search by code or note">
        {(rows) => <div className="table-scroll"><table className="sl-table rl-table">
          <thead><tr><th>Code</th><th>Status</th><th>Discount</th><th>End date</th><th className="is-number">Paid orders</th><th className="is-number">Revenue after refunds</th><th><span className="sl-sr">Actions</span></th></tr></thead>
          <tbody>{rows.map((entry) => <tr key={entry.id} className={entry.usable ? "" : "is-off"}>
            <td>
              <button type="button" className="sl-copy" onClick={() => copy(entry)} title="Copy code"><span><b>{entry.code}</b></span><Copy size={14} aria-hidden /></button>
              {(entry.label || !entry.livemode) && <small>{[entry.label, entry.livemode ? null : "Test mode"].filter(Boolean).join(" · ")}</small>}
            </td>
            <td className="is-state"><StateChip state={entry.state} /></td>
            <td className="is-wide" data-label="Discount"><strong>{describe(entry)}</strong><small>{where(entry)}</small></td>
            <td className="is-wide" data-label="End date">{ends(entry)}</td>
            <td className="is-number" data-label="Paid orders"><strong>{entry.stats.orders.toLocaleString("en-US")}{entry.max_redemptions ? ` of ${entry.max_redemptions.toLocaleString("en-US")}` : ""}</strong>{entry.stats.discounted > 0 && entry.stats.currency && <small>{formatMoney(entry.stats.discounted, entry.stats.currency)} given</small>}</td>
            <td className="is-number" data-label="Revenue"><strong>{entry.stats.orders && entry.stats.currency ? formatMoney(entry.stats.revenue, entry.stats.currency) : "—"}</strong></td>
            <td className="sl-actions">
              {entry.sale_id ? <Link className="button secondary small" href={`/admin/discounts/sale/${entry.sale_id}`}>Open its sale</Link>
                : !finished(entry) && <button type="button" className="button secondary small" onClick={() => toggle(entry)} disabled={pending === entry.id}>{entry.active ? "Pause" : "Turn on"}</button>}
            </td>
          </tr>)}</tbody>
        </table></div>}
      </RecordList>
        : <div className="empty-state"><TicketPercent size={28} /><h3>Your first code starts here.</h3><p>Pair a code with a short link in each video to see what really sells.</p></div>}
    </section>

    {codes.length > 0 && <section className="workspace-panel form-panel sl-create" aria-labelledby="dc-ty-title">
      <div className="sl-create-head"><h2 id="dc-ty-title">Thank-you pages</h2><p>Show one code right after someone pays, as a reason to come back. It disappears by itself once the code is paused, ends or is used up.</p></div>
      <div className="sl-grid"><div className="sl-field sl-wide">
        <span className="sl-label" id="dc-ty-label">Code to show</span>
        <Select items={thankYouItems} value={thankYou} onValueChange={(next) => { if (next !== null && next !== thankYou) void saveThankYou(String(next)); }}>
          <SelectTrigger aria-labelledby="dc-ty-label" className="sl-trigger"><SelectValue /></SelectTrigger>
          <SelectContent>{thankYouItems.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
        </Select>
        <small className="sl-hint">A limited code works well here, such as 15% off with 100 uses, so it stays a thank-you rather than a standing discount.</small>
      </div></div>
    </section>}

    <div className="workspace-note"><Check size={16} /> Every code is checked again when someone pays, so a paused, ended or used-up code is refused. Codes for every store live in the Stripe account taking payments; if you switch accounts, create those again.</div>
  </>;
}
