"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AlertTriangle, Check, ExternalLink, Loader2, PackageSearch, RefreshCw, Shapes, Wand2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { monaSans } from "@/app/studio-fonts";
import { Checkbox } from "@/components/ui/checkbox";
import { findCjVariant, sameChoices, type CjProductDetails, type CjShippingQuote, type CjShippingQuotes, type CjVariant } from "@/lib/cj-options";
import { COUNTRY_NAMES, inCountry, SHIP_COUNTRIES, type ShipCountry } from "@/lib/shipping-countries";
import { describeVariant, MAX_VARIANTS, parseMoney } from "@/lib/store-input";
import { marginBothWays, type PaidBy } from "@/lib/unit-margin";
import { applyCjOptions, cjChanges } from "./cj-draft";
import type { Draft, VariantDraft } from "./draft";
import { useMedia } from "./media";

const COUNTRIES = SHIP_COUNTRIES.map((code) => ({ value: code, label: COUNTRY_NAMES[code] }));
const FIRST_ROWS = 8;
const money = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
const whole = (n: number) => n.toLocaleString("en-US");
const days = (quote: CjShippingQuote) => quote.minDays === null ? null : quote.maxDays !== null && quote.maxDays !== quote.minDays ? `${quote.minDays}–${quote.maxDays} days` : `${quote.minDays} day${quote.minDays === 1 ? "" : "s"}`;
export const isCjLink = (url: string) => /^https:\/\/([a-z0-9-]+\.)*cjdropshipping\.com\//i.test(url.trim());

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const response = await fetch("/api/admin/suppliers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "CJ couldn't be reached. Please try again.");
  return data as T;
}

/** CJ's delivery price for each option on screen, a few at a time. Options CJ packs alike share one quote. */
function useCjShipping(pid: string | null, productId: string, country: ShipCountry, wanted: CjVariant[]) {
  const [quotes, setQuotes] = useState<Record<string, CjShippingQuote | null>>({});
  const [payer, setPayer] = useState<Partial<Record<ShipCountry, { paidBy: PaidBy; freeFrom: number | null }>>>({});
  const [failed, setFailed] = useState<{ batch: string; message: string } | null>(null);
  const waiting = [...new Map(wanted.map((v) => [v.parcel, v])).values()].filter((v) => !(`${pid}:${country}:${v.parcel}` in quotes)).slice(0, 3);
  const batch = pid ? waiting.map((v) => `${v.vid}|${v.parcel}`).join(",") : "";
  const problem = batch && failed?.batch === `${country}:${batch}` ? failed.message : null;
  useEffect(() => {
    if (!batch || problem) return;
    let current = true;
    const asked = batch.split(",").map((entry) => entry.split("|"));
    call<CjShippingQuotes>({ action: "cj-shipping", pid, productId, country, vids: asked.map(([vid]) => vid) })
      .then((result) => {
        setQuotes((all) => ({ ...all, ...Object.fromEntries(asked.map(([vid, parcel]) => [`${pid}:${country}:${parcel}`, result.quotes[vid] ?? null])) }));
        setPayer((all) => ({ ...all, [country]: { paidBy: result.paidBy, freeFrom: result.freeFrom } }));
      })
      .catch((error: Error) => { if (current) setFailed({ batch: `${country}:${batch}`, message: error.message }); });
    return () => { current = false; };
  }, [batch, country, pid, productId, problem]);
  return { quoteFor: (v: CjVariant) => quotes[`${pid}:${country}:${v.parcel}`], payer: payer[country], problem, retry: () => setFailed(null) };
}

const PAYER_NOTE: Record<PaidBy, (place: string) => React.ReactNode> = {
  buyer: () => <>Your customer pays the live price at checkout, so it isn&apos;t taken from what you keep.</>,
  store: (place) => <>Delivery to {place} is free for your customer, so you pay it and it&apos;s taken from what you keep.</>,
  "own-rate": () => <>US customers pay your own shipping rate from the Shipping tab, and you pay CJ. To charge CJ&apos;s live price instead, turn on supplier prices in <Link href="/admin/settings">Store settings</Link>.</>,
  off: (place) => <>You don&apos;t deliver to {place} yet. Switch it on in <Link href="/admin/settings">Store settings</Link>.</>,
};

/** The sizes and colours CJ sells, to choose which ones this product offers. */
function OptionPicker({ product, draft, url, open, onClose, update }: {
  product: CjProductDetails; draft: Draft; url: string; open: boolean; onClose: () => void; update: (change: (draft: Draft) => Draft) => void;
}) {
  const { importCjImages } = useMedia();
  const names = product.optionNames;
  const [picked, setPicked] = useState<Record<string, string[]>>(() => startingChoice(product, draft));
  const [photos, setPhotos] = useState(true);
  const [busy, setBusy] = useState(false);
  const chosen = product.variants.filter((v) => names.every((name) => picked[name]?.includes(v.options[name])));
  const { added, kept, removed } = cjChanges(draft, chosen, product.variants);
  const tooMany = chosen.length > MAX_VARIANTS;
  const pictures = [...new Set(chosen.map((v) => v.image).filter((image): image is string => !!image))].slice(0, 16);
  const order = draft.options.map((option) => option.name);

  const apply = async () => {
    setBusy(true);
    const saved = photos && pictures.length ? await importCjImages(url, pictures) : {};
    update((current) => applyCjOptions(current, chosen, product.variants, url, saved));
    toast.success(`${chosen.length} option${chosen.length === 1 ? "" : "s"} ready`, { description: "Check the prices below, then save. Nothing has changed for shoppers yet." });
    setBusy(false); onClose();
  };

  return <Dialog open={open} onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
    <DialogContent className={`${monaSans.variable} se-picker cj-picker`}>
      <DialogHeader>
        <DialogTitle>Choose what you sell</DialogTitle>
        <DialogDescription>These are the options CJ sells for this product. Pick the ones to offer; each is matched to CJ so orders, costs and stock use the right one.</DialogDescription>
      </DialogHeader>
      {names.map((name) => {
        const values = [...new Set(product.variants.map((v) => v.options[name]))], on = picked[name] ?? [];
        return <div key={name} role="group" aria-label={name}>
          <div className="cj-choice-head"><span>{name}<span>{on.length} of {values.length}</span></span>
          <button type="button" className="se-text-button" onClick={() => setPicked((all) => ({ ...all, [name]: on.length === values.length ? [] : values }))}>{on.length === values.length ? "Clear all" : "Select all"}</button></div>
          <div className="cj-chips">{values.map((value) => {
            const own = product.variants.filter((v) => v.options[name] === value), out = own.every((v) => v.stock === 0);
            const image = name === names[0] ? own.find((v) => v.image)?.image : null, active = on.includes(value);
            return <button key={value} type="button" aria-pressed={active} className={active ? "is-active" : ""} onClick={() => setPicked((all) => ({ ...all, [name]: active ? on.filter((entry) => entry !== value) : values.filter((entry) => entry === value || on.includes(entry)) }))}>
              {/* eslint-disable-next-line @next/next/no-img-element -- CJ's own photo, shown once while choosing */}
              {image && <img src={image} alt="" width={28} height={28} loading="lazy" />}{value}{out && <small>Sold out</small>}
            </button>;
          })}</div>
        </div>;
      })}
      {pictures.length > 0 && <label className="cj-photos"><Checkbox checked={photos} onCheckedChange={(next) => setPhotos(next === true)} /><span>Copy CJ&apos;s photo for each choice<small>Shoppers see it when they pick that option.</small></span></label>}
      <div className="cj-summary" aria-live="polite">
        <strong>{chosen.length} option{chosen.length === 1 ? "" : "s"}</strong>
        {tooMany ? <p className="se-inline-error">A product can have up to {MAX_VARIANTS}. Remove {chosen.length - MAX_VARIANTS} by leaving out a colour or size.</p>
          : chosen.length > 0 && <p>{[added ? `${added} new, starting at ${draft.variants[0]?.price ? `$${draft.variants[0].price}` : "no price yet"}` : "", kept ? `${kept} keep${kept === 1 ? "s" : ""} the price and stock you have now` : ""].filter(Boolean).join(" · ")}</p>}
        {!tooMany && chosen.length > 0 && removed.length > 0 && <p className="cj-warn"><AlertTriangle size={14} aria-hidden /><span>{removed.length === 1 ? "This option isn't in your choice and will be removed when you save: " : "These options aren't in your choice and will be removed when you save: "}{removed.map((v) => describeVariant(v.options, order)).join(", ")}</span></p>}
      </div>
      <div className="se-picker-foot">
        <button type="button" className="button secondary" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className="button primary" disabled={busy || !chosen.length || tooMany} onClick={() => void apply()}>{busy ? <Loader2 className="spin" size={15} aria-hidden /> : <Check size={15} aria-hidden />}{busy ? "Copying photos…" : "Use these options"}</button>
      </div>
    </DialogContent>
  </Dialog>;
}

/** What to tick first: the choices the product already has, else everything in stock that fits the limit. */
function startingChoice(product: CjProductDetails, draft: Draft): Record<string, string[]> {
  const names = product.optionNames, have = draft.variants.flatMap((v) => sameChoices(product.variants, v.options) ?? []);
  const from = have.length ? have : product.variants.filter((v) => v.stock !== 0);
  const values = Object.fromEntries(names.map((name) => [name, [...new Set(from.map((v) => v.options[name]))]]));
  const count = () => product.variants.filter((v) => names.every((name) => values[name].includes(v.options[name]))).length;
  while (names.length && count() > MAX_VARIANTS && values[names[0]].length > 1) values[names[0]] = values[names[0]].slice(0, -1);
  return values;
}

function OptionRow({ variant, label, product, match, shared, country, quote, waiting, payer, ownRate, onMatch }: {
  variant: VariantDraft; label: string; product: CjProductDetails; match: CjVariant | null; shared: boolean; country: ShipCountry;
  quote: CjShippingQuote | null | undefined; waiting: boolean; payer?: { paidBy: PaidBy; freeFrom: number | null }; ownRate: number | null; onMatch: (cj: CjVariant) => void;
}) {
  const items = product.variants.map((v) => ({ value: v.vid, label: v.label || "Only option" }));
  const price = parseMoney(variant.price), priced = Number.isFinite(price) && price > 0;
  const paidBy = payer && country === "US" && payer.freeFrom !== null && priced && price >= payer.freeFrom ? "store" : payer?.paidBy;
  const keep = match && quote && priced && paidBy ? marginBothWays(price, match.cost, quote.amount, { paidBy, ownRate: country === "US" ? ownRate : null }) : null;
  const percent = (value: number | null) => value === null ? "" : `${Math.round(value * 100)}%`;
  return <li className="cj-row">
    <div className="cj-row-head">
      <strong>{label}</strong>
      {product.variants.length > 1 && <Select items={items} value={match?.vid ?? null} onValueChange={(next) => { const cj = product.variants.find((v) => v.vid === next); if (cj) onMatch(cj); }}>
        <SelectTrigger className={`cj-select${match ? "" : " is-empty"}`} aria-label={`CJ option for ${label}`}><SelectValue placeholder="Choose the CJ option" /></SelectTrigger>
        <SelectContent alignItemWithTrigger={false} sideOffset={6} className={`${monaSans.variable} cj-select-list`}>{items.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
      </Select>}
    </div>
    {match ? <dl>
      <div><dt>CJ cost</dt><dd>{money(match.cost)}{match.weight !== null && <small>{whole(match.weight)} g</small>}</dd></div>
      <div><dt>In stock</dt><dd className={match.stock === 0 ? "is-low" : ""}>{match.stock === null ? "Unknown" : match.stock === 0 ? "Sold out" : whole(match.stock)}{match.stock !== null && match.stock > 0 && <small>{match.usStock ? `${whole(match.usStock)} in the US` : "None in the US"}</small>}</dd></div>
      <div><dt>Shipping</dt><dd>{quote ? <>{money(quote.amount)}<small>{[days(quote), quote.from === "US" ? "from the US" : ""].filter(Boolean).join(" ")}</small></> : quote === null ? <small>CJ can&apos;t deliver here</small> : waiting ? <span className="cj-loading" role="status" aria-label="Getting CJ's shipping price" /> : "—"}</dd></div>
      <div><dt>You keep</dt><dd className={keep && keep.now.margin !== null && keep.now.margin < 0.2 ? "is-low" : ""}>{keep?.now.profit != null ? <>{money(keep.now.profit)} <em>{percent(keep.now.margin)}</em>{keep.other?.margin != null && <small>{percent(keep.other.margin)} if {keep.otherPays === "store" ? "you pay" : "they pay"} shipping</small>}</> : !priced ? <small>Add a price</small> : quote === undefined && waiting ? <span className="cj-loading" /> : "—"}</dd></div>
    </dl> : null}
    {!match && <p className="cj-warn"><AlertTriangle size={14} aria-hidden /><span>Not matched to CJ yet, so orders can&apos;t say which one to send.</span></p>}
    {match && shared && <p className="cj-warn"><AlertTriangle size={14} aria-hidden /><span>Another option uses this same CJ option. Check which is right.</span></p>}
  </li>;
}

/** The product's CJ listing: real options, cost, stock and delivery, and which CJ option each of yours is. */
export function CjPanel({ draft, update }: { draft: Draft; update: (change: (draft: Draft) => Draft) => void }) {
  const { productId } = useMedia();
  const linked = draft.variants.find((v) => isCjLink(v.supplierUrl))?.supplierUrl.trim() ?? null;
  const [typed, setTyped] = useState(""), [pasted, setPasted] = useState<string | null>(null);
  const url = linked ?? pasted;
  const [loaded, setLoaded] = useState<{ url: string; product?: CjProductDetails; problem?: string } | null>(null);
  const [attempt, setAttempt] = useState(0), [refreshing, setRefreshing] = useState(false);
  const [country, setCountry] = useState<ShipCountry>("US"), [picking, setPicking] = useState(false), [all, setAll] = useState(false);

  useEffect(() => {
    if (!url) return;
    let current = true;
    // A link still being typed isn't looked up on every key.
    const id = window.setTimeout(() => {
      call<{ product: CjProductDetails }>({ action: "cj-product", url, fresh: attempt > 0 })
        .then(({ product }) => { if (current) setLoaded({ url, product }); })
        .catch((error: Error) => { if (current) setLoaded((was) => attempt > 0 && was?.url === url && was.product ? (toast.error(error.message), was) : { url, problem: error.message }); })
        .finally(() => { if (current) setRefreshing(false); });
    }, linked ? 500 : 0);
    return () => { current = false; window.clearTimeout(id); };
  }, [url, linked, attempt]);

  const product = loaded && loaded.url === url ? loaded.product ?? null : null, problem = loaded && loaded.url === url ? loaded.problem ?? null : null;
  const rows = useMemo(() => product ? draft.variants.filter((v) => v.supplierUrl.trim() === url).map((variant) => ({ variant, match: findCjVariant(product.variants, variant.supplierSku) })) : [], [product, draft.variants, url]);
  const shown = all ? rows : rows.slice(0, FIRST_ROWS);
  const shipping = useCjShipping(product?.pid ?? null, productId, country, shown.flatMap((row) => row.match ?? []));
  const uses = new Map<string, number>();
  for (const row of rows) if (row.match) uses.set(row.match.vid, (uses.get(row.match.vid) ?? 0) + 1);
  const byName = product ? rows.flatMap(({ variant, match }) => { const same = sameChoices(product.variants, variant.options); return same && same.vid !== match?.vid ? [{ id: variant.id, cj: same }] : []; }) : [];
  const rates = draft.profiles.find((profile) => profile.id === draft.shippingProfileId)?.rates.filter((rate) => rate.market === "US" && rate.active).map((rate) => parseMoney(rate.amount)).filter(Number.isFinite) ?? [];
  const setSku = (changes: { id: string; cj: CjVariant }[]) => update((current) => ({ ...current, variants: current.variants.map((v) => { const change = changes.find((entry) => entry.id === v.id); return change ? { ...v, supplierSku: change.cj.sku ?? change.cj.vid } : v; }) }));
  const order = draft.options.map((option) => option.name);
  const refresh = () => { setRefreshing(true); setAttempt((n) => n + 1); };
  const needsChoices = !!product && product.variants.length > 1 && rows.length === 1 && !Object.keys(rows[0].variant.options).length;

  return <section id="se-cj" className="workspace-panel form-panel cj-panel">
    <div className="form-section-heading"><span className="step-number"><PackageSearch size={15} aria-hidden /></span><div><h2>CJ supplier details</h2><p>{url ? "Live from CJ, and only you can see it." : "Buying this from CJ Dropshipping? Paste its link to bring in the real options, cost, stock and delivery prices."}</p></div></div>
    {!url && <form className="cj-link" onSubmit={(event) => { event.preventDefault(); if (typed.trim()) setPasted(typed.trim()); }}>
      <input type="url" value={typed} onChange={(event) => setTyped(event.target.value)} placeholder="https://cjdropshipping.com/product/…" aria-label="CJ product link" />
      <button type="submit" className="button secondary" disabled={!typed.trim()}>Get details</button>
    </form>}
    {url && !product && !problem && <p className="cj-wait" role="status"><Loader2 className="spin" size={15} aria-hidden />Getting this product from CJ…</p>}
    {problem && <div className="cj-warn" role="alert"><AlertTriangle size={14} aria-hidden /><span>{problem} <button type="button" className="se-text-button" onClick={() => { setLoaded(null); setAttempt((n) => n + 1); }}>Try again</button>{!linked && <> · <button type="button" className="se-text-button" onClick={() => { setPasted(null); setLoaded(null); }}>Use another link</button></>}</span></div>}
    {product && <>
      <div className="cj-card">
        {/* eslint-disable-next-line @next/next/no-img-element -- CJ's own photo of its listing */}
        {product.image && <img src={product.image} alt="" width={60} height={60} />}
        <div>
          <strong>{product.name}</strong>
          <span>{[`${product.variants.length} option${product.variants.length === 1 ? "" : "s"}`, product.materials.join(", "), product.category?.split(/\s*[>/]\s*/).at(-1)].filter(Boolean).join(" · ")}</span>
          <span className="cj-links"><a href={product.url} target="_blank" rel="noopener noreferrer">View on CJ<ExternalLink size={12} aria-hidden /></a>
            <button type="button" className="se-text-button" disabled={refreshing} onClick={refresh}><RefreshCw size={12} className={refreshing ? "spin" : ""} aria-hidden />{refreshing ? "Refreshing…" : "Refresh"}</button></span>
        </div>
      </div>
      {needsChoices && <p className="cj-warn cj-warn-box"><AlertTriangle size={15} aria-hidden /><span><strong>Shoppers can&apos;t choose a {product.optionNames.map((name) => name.toLowerCase()).join(" or ")} yet.</strong> CJ sells this in {product.variants.length} options. Choose the ones to offer.</span></p>}
      <div className="cj-actions">
        {product.variants.length > 1 ? <button type="button" className={`button ${needsChoices || !linked ? "primary" : "secondary"} small`} onClick={() => setPicking(true)}><Shapes size={15} aria-hidden />Choose {product.optionNames.map((name) => name.toLowerCase()).join(" and ")}</button>
          : !linked && <button type="button" className="button primary small" onClick={() => { update((current) => applyCjOptions(current, product.variants, product.variants, url!)); }}><Check size={15} aria-hidden />Use this product</button>}
        {byName.length > 0 && !needsChoices && <button type="button" className="button secondary small" onClick={() => { setSku(byName); toast.success(`${byName.length} matched by name`, { description: "Check them, then save." }); }}><Wand2 size={15} aria-hidden />Match {byName.length} by name</button>}
        {rows.length > 0 && <div className="cj-ship-to"><span id="cj-ship-to">Shipping to</span>
          <Select items={COUNTRIES} value={country} onValueChange={(next) => { if (next) setCountry(next as ShipCountry); }}>
            <SelectTrigger className="cj-select" aria-labelledby="cj-ship-to"><SelectValue /></SelectTrigger>
            <SelectContent alignItemWithTrigger={false} sideOffset={6} className={`${monaSans.variable} cj-select-list`}>{COUNTRIES.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
          </Select></div>}
      </div>
      {rows.length > 0 && <ul className="cj-rows">{shown.map(({ variant, match }) => <OptionRow key={variant.id} variant={variant} product={product} match={match} shared={!!match && (uses.get(match.vid) ?? 0) > 1}
        label={Object.keys(variant.options).length ? describeVariant(variant.options, order) : "Your product"} country={country} quote={match ? shipping.quoteFor(match) : undefined} waiting={!shipping.problem}
        payer={shipping.payer} ownRate={rates.length ? Math.min(...rates) : null} onMatch={(cj) => setSku([{ id: variant.id, cj }])} />)}</ul>}
      {rows.length > FIRST_ROWS && <button type="button" className="se-text-button cj-more" onClick={() => setAll((open) => !open)}>{all ? "Show fewer" : `Show all ${rows.length} options`}</button>}
      {shipping.problem && <p className="cj-warn" role="alert"><AlertTriangle size={14} aria-hidden /><span>{shipping.problem} <button type="button" className="se-text-button" onClick={shipping.retry}>Reload shipping prices</button></span></p>}
      {rows.length > 0 && shipping.payer && <p className="field-help">Shipping is CJ&apos;s cheapest live price for one item to {inCountry(country)}. {PAYER_NOTE[shipping.payer.paidBy](inCountry(country))} What you keep is after estimated card fees, before ads.</p>}
      {picking && url && <OptionPicker product={product} draft={draft} url={url} open onClose={() => setPicking(false)} update={update} />}
    </>}
  </section>;
}
