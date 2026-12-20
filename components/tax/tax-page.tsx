"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowUpRight, Building2, Download, MapPin, Plus, Receipt, ShieldCheck } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EU_COUNTRIES, REGISTRATION_KINDS, THRESHOLDS_REVIEWED, US_STATES, type LocationSales, type RegistrationKind, type TaxRegistration } from "@/lib/tax-shared";
import type { HeadOffice } from "@/lib/tax-setup";
import type { TaxActivity, TaxReportRow } from "@/lib/tax-report";

const COUNTRY_CODES = "AE AR AT AU BE BG BR CA CH CL CO CY CZ DE DK EE EG ES FI FR GB GH GR HK HR HU ID IE IL IN IS IT JP KE KR LT LU LV MA MT MX MY NG NL NO NZ PE PH PK PL PT RO SA SE SG SI SK TH TR TW UA US VN ZA".split(" ");
const countryName = (() => {
  try { const names = new Intl.DisplayNames(["en"], { type: "region" }); return (code: string) => names.of(code) ?? code; } catch { return (code: string) => code; }
})();
const COUNTRIES = COUNTRY_CODES.map((code) => ({ code, name: countryName(code) })).sort((a, b) => a.name.localeCompare(b.name));
const money = (cents: number, currency = "USD") => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
const day = (seconds: number) => new Date(seconds * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

async function send(url: string, method: string, body?: unknown) {
  const response = await fetch(url, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) throw new Error(data.error || "That didn't work. Please try again.");
}

function Step({ n, icon, title, text, done, children, action }: { n: number; icon: React.ReactNode; title: string; text: string; done?: boolean; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className={`tx-panel tx-step ${done ? "is-done" : ""}`} aria-labelledby={`tx-step-${n}`}>
      <header className="tx-step-head">
        <span className="tx-step-icon" aria-hidden="true">{icon}</span>
        <div className="tx-step-title">
          <span className="tx-step-n">Step {n}{done ? " · done" : ""}</span>
          <h2 id={`tx-step-${n}`}>{title}</h2>
          <p>{text}</p>
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

/** Step 1: the business address Stripe Tax needs before it can work anything out. */
export function TaxAddress({ address, missing }: { address: HeadOffice | null; missing: string[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState(!address);
  const [form, setForm] = useState<HeadOffice>(address ?? { line1: "", line2: "", city: "", state: "", postal_code: "", country: "" });
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const set = (key: keyof HeadOffice) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm((f) => ({ ...f, [key]: event.target.value }));
  function save(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    start(async () => {
      try { await send("/api/admin/tax/address", "POST", form); toast.success("Business address saved"); setEditing(false); router.refresh(); }
      catch (cause) { setError((cause as Error).message); }
    });
  }
  const lines = address ? [address.line1, address.line2, [address.city, address.state, address.postal_code].filter(Boolean).join(" "), countryName(address.country)].filter(Boolean) : [];
  return (
    <Step n={1} icon={<Building2 size={20} />} title="Your business address" done={!!address && !missing.length}
      text="Where your business is based. Stripe uses it to work out the right tax, and it isn't shown to shoppers."
      action={address && !editing ? <button type="button" className="button secondary tx-small" onClick={() => setEditing(true)}>Edit</button> : null}>
      {!editing && address ? (
        <address className="tx-address">{lines.map((line) => <span key={line}>{line}</span>)}</address>
      ) : (
        <form className="tx-form" onSubmit={save}>
          <label className="tx-field tx-wide"><span>Street address</span><input required value={form.line1} onChange={set("line1")} autoComplete="address-line1" maxLength={200} /></label>
          <label className="tx-field tx-wide"><span>Apartment, suite (optional)</span><input value={form.line2} onChange={set("line2")} autoComplete="address-line2" maxLength={200} /></label>
          <label className="tx-field"><span>City</span><input required value={form.city} onChange={set("city")} autoComplete="address-level2" maxLength={100} /></label>
          <label className="tx-field"><span>State or county (optional)</span><input value={form.state} onChange={set("state")} autoComplete="address-level1" maxLength={100} /></label>
          <label className="tx-field"><span>Postcode</span><input value={form.postal_code} onChange={set("postal_code")} autoComplete="postal-code" maxLength={20} /></label>
          <label className="tx-field"><span>Country</span>
            <select required value={form.country} onChange={set("country")} autoComplete="country">
              <option value="" disabled>Choose a country</option>
              {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
            </select>
          </label>
          {error && <p className="form-error tx-wide" role="alert">{error}</p>}
          <div className="tx-actions tx-wide">
            {address && <button type="button" className="button secondary" onClick={() => { setForm(address); setEditing(false); setError(""); }}>Cancel</button>}
            <button type="submit" className="button primary" disabled={pending}>{pending ? "Saving…" : "Save address"}</button>
          </div>
        </form>
      )}
    </Step>
  );
}

/** Step 2: where the merchant holds a tax registration. Tax is only ever charged in these places. */
export function TaxRegistrations({ registrations, disabled }: { registrations: TaxRegistration[]; disabled: boolean }) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [kind, setKind] = useState<RegistrationKind | "">("");
  const [place, setPlace] = useState("");
  const [error, setError] = useState("");
  const [ending, setEnding] = useState<TaxRegistration | null>(null);
  const [pending, start] = useTransition();
  const chosen = REGISTRATION_KINDS.find((k) => k.kind === kind);
  const places = chosen?.pick === "us_state" ? Object.entries(US_STATES) : chosen?.pick === "eu_country" ? Object.entries(EU_COUNTRIES) : [];
  function close() { setAdding(false); setKind(""); setPlace(""); setError(""); }
  function add(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    start(async () => {
      try { await send("/api/admin/tax/registrations", "POST", { kind, place }); toast.success("Registration added: tax is now charged there"); close(); router.refresh(); }
      catch (cause) { setError((cause as Error).message); }
    });
  }
  function end() {
    const target = ending;
    if (!target) return;
    start(async () => {
      try { await send(`/api/admin/tax/registrations?id=${encodeURIComponent(target.id)}`, "DELETE"); toast.success(`Stopped collecting in ${target.label.split(" · ")[0]}`); setEnding(null); router.refresh(); }
      catch (cause) { toast.error((cause as Error).message); }
    });
  }
  return (
    <Step n={2} icon={<MapPin size={20} />} title="Where you're registered" done={registrations.length > 0}
      text="Add each place you hold a sales tax or VAT registration. Shoppers there pay tax at checkout; everywhere else, they don't."
      action={<button type="button" className="button primary tx-small" disabled={disabled} title={disabled ? "Save your business address first" : undefined} onClick={() => setAdding(true)}><Plus size={15} aria-hidden="true" /> Add registration</button>}>
      {registrations.length ? (
        <ul className="tx-regs">
          {registrations.map((r) => (
            <li key={r.id}>
              <span className="tx-reg-main"><strong>{r.label}</strong><small>{r.status === "scheduled" ? `Starts ${day(r.since)}` : `Since ${day(r.since)}`}{r.until ? ` · ends ${day(r.until)}` : ""}</small></span>
              <span className={`tx-pill ${r.status === "active" ? "is-good" : ""}`}>{r.status === "active" ? "Collecting" : "Scheduled"}</span>
              {!r.until && <button type="button" className="tx-link-button" onClick={() => setEnding(r)}>Stop</button>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="tx-none">{disabled ? "Save your business address first, then add where you're registered." : "No registrations yet, so no tax is added at checkout."}</p>
      )}

      <Dialog open={adding} onOpenChange={(open) => (open ? setAdding(true) : close())}>
        <DialogContent className="tx-dialog">
          <DialogHeader>
            <DialogTitle>Add a registration</DialogTitle>
            <DialogDescription>Only add places where you already hold a registration. Tax starts being added at checkout straight away.</DialogDescription>
          </DialogHeader>
          <form className="tx-form tx-dialog-form" onSubmit={add}>
            <fieldset className="tx-kinds tx-wide">
              <legend>Kind of registration</legend>
              {REGISTRATION_KINDS.map((k) => (
                <label key={k.kind} className={`tx-kind ${kind === k.kind ? "is-on" : ""}`}>
                  <input type="radio" name="kind" value={k.kind} checked={kind === k.kind} onChange={() => { setKind(k.kind); setPlace(""); }} />
                  <span><strong>{k.label}</strong><small>{k.hint}</small></span>
                </label>
              ))}
            </fieldset>
            {chosen?.pick && (
              <label className="tx-field tx-wide"><span>{chosen.pick === "us_state" ? "State" : "Country"}</span>
                <select required value={place} onChange={(e) => setPlace(e.target.value)}>
                  <option value="" disabled>{chosen.pick === "us_state" ? "Choose a state" : "Choose a country"}</option>
                  {places.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                </select>
              </label>
            )}
            {error && <p className="form-error tx-wide" role="alert">{error}</p>}
            <div className="tx-actions tx-wide">
              <button type="button" className="button secondary" onClick={close}>Cancel</button>
              <button type="submit" className="button primary" disabled={pending || !kind || (!!chosen?.pick && !place)}>{pending ? "Adding…" : "Add registration"}</button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!ending} onOpenChange={(open) => !open && setEnding(null)}>
        <AlertDialogContent className="confirm-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Stop collecting in {ending?.label.split(" · ")[0]}?</AlertDialogTitle>
            <AlertDialogDescription>From now on, shoppers there won&apos;t be charged this tax. Past orders and what you collected stay on record, and you can add the registration again later.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="button secondary">Keep it</AlertDialogCancel>
            <button type="button" className="button primary" disabled={pending} onClick={end}>{pending ? "Stopping…" : "Stop collecting"}</button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Step>
  );
}

/** Step 3: the master switch. On by itself when the first registration is added. */
export function TaxCollectSwitch({ collect, ready, registrations }: { collect: boolean; ready: boolean; registrations: number }) {
  const router = useRouter();
  const [on, setOn] = useState(collect);
  const [pending, start] = useTransition();
  function change(next: boolean) {
    setOn(next);
    start(async () => {
      try { await send("/api/admin/settings/tax", "POST", { collect: next }); toast.success(next ? "Tax will be added at checkout" : "Tax is off at checkout"); router.refresh(); }
      catch (cause) { setOn(!next); toast.error((cause as Error).message); }
    });
  }
  const note = !ready ? "Save your business address first." : !registrations ? "Add a registration first." : on ? `Added at checkout in ${registrations} ${registrations === 1 ? "place" : "places"}.` : "Off: shoppers aren't charged tax anywhere.";
  return (
    <Step n={3} icon={<ShieldCheck size={20} />} title="Collect tax at checkout" done={on && ready && registrations > 0} text="Turn this off to pause tax everywhere without removing your registrations.">
      <div className="tx-switch-row">
        <label htmlFor="tx-collect"><strong>Collect tax at checkout</strong><small>{note}</small></label>
        <Switch id="tx-collect" checked={on} disabled={pending || (!on && (!ready || !registrations))} onCheckedChange={change} />
      </div>
    </Step>
  );
}

const STATE_LABEL: Record<LocationSales["state"], string> = { over: "Over threshold", near: "Getting close", registered: "Registered", watch: "Under threshold", none: "No threshold here" };

export function TaxThresholds({ activity, stripeTax }: { activity: TaxActivity; stripeTax: string }) {
  const { locations } = activity;
  return (
    <section className="tx-panel" aria-labelledby="tx-thresholds">
      <header className="tx-section-head">
        <div>
          <h2 id="tx-thresholds">Sales by place, last 12 months</h2>
          <p>US states make you register once yearly sales there pass a threshold, usually $100,000. Over a threshold and not registered? Register with that state, then add it in Setup.</p>
        </div>
        <a className="button secondary tx-small" href={stripeTax} target="_blank" rel="noopener noreferrer">Stripe&apos;s monitoring <ArrowUpRight size={14} aria-hidden="true" /></a>
      </header>
      {locations.length ? (
        <div className="tx-table-wrap">
          <table className="tx-table">
            <thead><tr><th scope="col">Place</th><th scope="col">Orders</th><th scope="col">Sales</th><th scope="col">Threshold</th><th scope="col" className="tx-col-bar">Progress</th><th scope="col">Status</th></tr></thead>
            <tbody>
              {locations.map((l) => {
                const ratio = l.threshold ? Math.min(1, l.sales / (l.threshold * 100)) : 0;
                return (
                  <tr key={`${l.country}-${l.region}`}>
                    <th scope="row">{l.name}{l.country === "US" && l.region ? <small>United States</small> : null}</th>
                    <td>{l.orders}</td>
                    <td>{money(l.sales)}</td>
                    <td>{l.threshold ? money(l.threshold * 100).replace(/\.00$/, "") : "—"}</td>
                    <td className="tx-col-bar">{l.threshold ? <span className={`tx-bar is-${l.state}`} role="img" aria-label={`${Math.round(ratio * 100)}% of the threshold`}><span style={{ width: `${Math.max(2, Math.round(ratio * 100))}%` }} /></span> : null}</td>
                    <td><span className={`tx-pill is-${l.state}`}>{STATE_LABEL[l.state]}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="tx-none">No sales with a known location in the last 12 months yet.</p>
      )}
      <ul className="tx-notes">
        <li>Sales are before tax and refunds, in US dollar orders. Thresholds are a guide (reviewed {THRESHOLDS_REVIEWED}); some states also count orders, and Stripe&apos;s monitoring and the state&apos;s own site have the final say.</li>
        <li>Outside the US, most countries tax foreign sellers of digital products from the first sale (the UK and EU among them), while goods are usually handled at import. Check the rules for where you sell.</li>
        {activity.unknownOrders > 0 && <li>{activity.unknownOrders} {activity.unknownOrders === 1 ? "order has" : "orders have"} no recorded location (older digital orders), so {activity.unknownOrders === 1 ? "it isn't" : "they aren't"} counted above.</li>}
        {activity.otherCurrencyOrders > 0 && <li>{activity.otherCurrencyOrders} {activity.otherCurrencyOrders === 1 ? "order" : "orders"} in other currencies {activity.otherCurrencyOrders === 1 ? "is" : "are"} left out of these totals.</li>}
      </ul>
    </section>
  );
}

function monthLabel(month: string) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
}
function lastMonths(count = 24, now = new Date()) {
  return Array.from({ length: count }, (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
}

export function TaxReportView({ rows, from, to }: { rows: TaxReportRow[]; from: string; to: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const months = lastMonths();
  const go = (next: { from?: string; to?: string }) => {
    const f = next.from ?? from, t = next.to ?? to;
    start(() => router.replace(`/admin/tax?tab=report&from=${f}&to=${t <  f ? f : t}`, { scroll: false }));
  };
  const totals = new Map<string, { tax: number; sales: number; orders: number }>();
  for (const r of rows) { const t = totals.get(r.currency) ?? { tax: 0, sales: 0, orders: 0 }; t.tax += r.tax; t.sales += r.sales; t.orders += r.orders; totals.set(r.currency, t); }
  return (
    <section className={`tx-panel ${pending ? "is-pending" : ""}`} aria-labelledby="tx-report">
      <header className="tx-section-head">
        <div>
          <h2 id="tx-report">Tax collected</h2>
          <p>By month and place, ready for your return or your accountant. File and pay it with each tax authority yourself.</p>
        </div>
        {/* A file download, so a plain link. */}
        <a className="button primary tx-small" href={`/api/admin/tax/report?from=${from}&to=${to}`} download><Download size={15} aria-hidden="true" /> Download CSV</a>
      </header>
      <div className="tx-range">
        <label className="tx-field"><span>From</span><select value={from} onChange={(e) => go({ from: e.target.value })}>{months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</select></label>
        <label className="tx-field"><span>To</span><select value={to} onChange={(e) => go({ to: e.target.value })}>{months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</select></label>
        <div className="tx-totals" aria-live="polite">
          {[...totals.entries()].map(([currency, t]) => <span key={currency}><Receipt size={14} aria-hidden="true" /> <strong>{money(t.tax, currency)}</strong> tax on {money(t.sales, currency)} from {t.orders} {t.orders === 1 ? "order" : "orders"}</span>)}
        </div>
      </div>
      {rows.length ? (
        <div className="tx-table-wrap">
          <table className="tx-table">
            <thead><tr><th scope="col">Month</th><th scope="col">Place</th><th scope="col">Orders</th><th scope="col">Sales before tax</th><th scope="col">Refunded</th><th scope="col">Tax collected</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={`${r.month}-${r.country}-${r.region}-${r.currency}`}>
                  <td>{monthLabel(r.month)}</td>
                  <th scope="row">{r.place}{r.country === "US" && r.region ? <small>United States</small> : null}</th>
                  <td>{r.orders}</td>
                  <td>{money(r.sales, r.currency)}</td>
                  <td>{r.refunds ? money(r.refunds, r.currency) : "—"}</td>
                  <td><strong>{money(r.tax, r.currency)}</strong></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="tx-none">No orders between {monthLabel(from)} and {monthLabel(to)}.</p>
      )}
    </section>
  );
}
