"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, ArrowRight, Check, CircleCheck, ExternalLink, Loader2, Package, Search, Store, Truck } from "lucide-react";
import { monaSans } from "@/app/studio-fonts";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { dollars, researchApi } from "@/components/research/api";
import { supplierCall, useCjShipping } from "@/components/store-editor/cj-shipping";
import type { CjProductDetails, CjShippingQuote, CjVariant } from "@/lib/cj-options";
import { unitEconomics, type CjProduct } from "@/lib/research.types";
import type { AddChoices, AddResult, AddTarget } from "@/lib/storefront-add";
import { MAX_GALLERY, MAX_VARIANTS, moneyInput, parseMoney } from "@/lib/store-input";
import { unitMargin } from "@/lib/unit-margin";
import "./add-to-storefront.css";

// "Add to storefront": from a CJ product or a saved idea to a draft inside the merchant's storefront, without
// a single-product store on the way. Everything the supplier says is shown for review first.

export type AddSource = { url?: string; ideaId?: string; search?: string };

const FIRST_ROWS = 7, FIRST_PHOTOS = 8;
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const time = (quote: CjShippingQuote) => quote.minDays === null ? "" : quote.maxDays !== null && quote.maxDays !== quote.minDays ? `${quote.minDays}–${quote.maxDays} days` : `${quote.minDays} days`;

async function api<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .catch(() => { throw new Error("You seem to be offline. Check your connection and try again."); });
  const result = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(result.error ?? "Something went wrong. Please try again.");
  return result;
}
const products = <T,>(body: Record<string, unknown>) => api<T>("/api/admin/site/products", body);

/** What the buyer pays for US delivery in this storefront. */
const charged = (place: AddTarget | undefined, quote: CjShippingQuote) =>
  place?.rule === "free" ? 0 : place?.rule === "rates" && place.ownRate !== null ? place.ownRate : quote.amount;

/** The price ending in .99 that leaves this share of it after the product, its delivery and card fees. */
function priceFor(share: number, cost: number, shipping: number, delivery: number) {
  const least = (cost + shipping + 30 - delivery * 0.971) / (0.971 - share);
  return Math.max(99, Math.ceil((least + 1) / 100) * 100 - 1);
}

export function AddToStorefront({ source, storefrontId, storefrontName, onClose, onAdded }: {
  source: AddSource;
  /** Set inside a storefront: the product goes there. */
  storefrontId?: string; storefrontName?: string;
  onClose: () => void;
  /** Called once the draft exists, before the merchant closes the window. */
  onAdded?: (result: { productId: string; storefrontId: string }) => void;
}) {
  const [picked, setPicked] = useState<{ url?: string } | null>(source.url || (source.ideaId && source.search === undefined) ? { url: source.url } : null);
  const [query, setQuery] = useState(source.search ?? "");
  const [added, setAdded] = useState<(Partial<AddResult> & { productId: string; storefrontId: string; name: string; place: string }) | null>(null);
  const [busy, setBusy] = useState(false);

  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
    <DialogContent overlayClassName="ats-overlay" className={`${monaSans.variable} ats-dialog`}>
      <header className="ats-head">
        <DialogTitle>{added ? "Added as a draft" : picked ? "Add to storefront" : "Find a product"}</DialogTitle>
        <DialogDescription>{added ? "Nothing is on sale until you publish it." : picked ? "Check what the supplier sent, choose what to sell and set your price." : "Search CJ Dropshipping’s catalogue. Pick a product to see its options, cost and delivery."}</DialogDescription>
      </header>
      {added ? <Added result={added} inStorefront={!!storefrontId} onAnother={() => { setAdded(null); setPicked(null); }} onClose={onClose} />
        : picked ? <Choose key={picked.url ?? source.ideaId} url={picked.url} ideaId={source.ideaId} fixed={storefrontId} fixedName={storefrontName} onBusy={setBusy}
            onSearch={(words) => { setQuery((now) => now || words); setPicked(null); }} canGoBack={source.search !== undefined || !!query}
            onDone={(result) => { setAdded(result); onAdded?.(result); }} />
          : <Find query={query} setQuery={setQuery} onPick={(product) => setPicked({ url: product.url })} />}
    </DialogContent>
  </Dialog>;
}

function Find({ query, setQuery, onPick }: { query: string; setQuery: (value: string) => void; onPick: (product: CjProduct) => void }) {
  const [results, setResults] = useState<CjProduct[] | null>(null);
  const [usStock, setUsStock] = useState(false), [pending, setPending] = useState(false), [error, setError] = useState("");
  async function search(us = usStock) {
    if (query.trim().length < 2) return;
    setPending(true); setError("");
    try { setResults((await researchApi<{ products: CjProduct[] }>({ action: "cj-search", query: query.trim().slice(0, 100), usStock: us })).products); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "The search didn’t work. Please try again."); }
    finally { setPending(false); }
  }
  return <>
    <form className="ats-search" onSubmit={(event) => { event.preventDefault(); void search(); }}>
      <label><span className="sr-only">Search CJ</span><Search size={17} aria-hidden /><input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} maxLength={100} placeholder="Try “linen shirt” or “travel mug”" /></label>
      <button className="button primary" disabled={pending || query.trim().length < 2}>{pending ? <Loader2 className="ats-spin" size={16} aria-hidden /> : null}Search</button>
    </form>
    <label className="ats-check"><Checkbox checked={usStock} onCheckedChange={(on) => { setUsStock(on); if (results) void search(on); }} />In CJ&apos;s US warehouse only, for delivery in days rather than weeks</label>
    <div className="ats-body">
      {error && <p className="form-error" role="alert">{error}</p>}
      {pending ? <div className="ats-results" role="status" aria-label="Searching CJ">{Array.from({ length: 8 }, (_, i) => <i key={i} className="ats-ghost" />)}</div>
        : results?.length === 0 ? <p className="ats-empty">CJ has nothing for that search. Try simpler words.</p>
        : results ? <div className="ats-results">{results.map((product) => <button type="button" key={product.id} className="ats-result" onClick={() => onPick(product)}>
          {/* eslint-disable-next-line @next/next/no-img-element -- supplier photo from CJ's own CDN */}
          {product.image ? <img src={product.image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <i className="ats-blank" />}
          <strong>{product.name}</strong>
          <span>{[product.cost !== null ? `from ${dollars(product.cost)}` : "", product.listed ? `${compact.format(product.listed)} stores` : ""].filter(Boolean).join(" · ")}</span>
          <small>{product.stock === 0 ? "Out of stock" : [typeof product.stock === "number" ? `${compact.format(product.stock)} in stock` : "", product.usStock ? "US warehouse" : ""].filter(Boolean).join(" · ")}</small>
        </button>)}</div>
        : <p className="ats-empty"><Package size={22} aria-hidden />Results show here with their cost, stock and how many stores sell them.</p>}
    </div>
  </>;
}

type Done = { productId: string; storefrontId: string; name: string; place: string } & Partial<AddResult>;
function Choose({ url, ideaId, fixed, fixedName, canGoBack, onSearch, onDone, onBusy }: {
  url?: string; ideaId?: string; fixed?: string; fixedName?: string; canGoBack: boolean;
  onSearch: (words: string) => void; onDone: (result: Done) => void; onBusy: (busy: boolean) => void;
}) {
  const [choices, setChoices] = useState<AddChoices | null>(null), [problem, setProblem] = useState(""), [attempt, setAttempt] = useState(0);
  const [placeId, setPlaceId] = useState(fixed ?? "");
  useEffect(() => {
    let current = true;
    products<AddChoices>({ action: "choices", ...(url ? { url } : {}), ...(ideaId ? { ideaId } : {}) })
      .then((result) => { if (!current) return; setChoices(result); setPlaceId((now) => now || (result.targets.length === 1 ? result.targets[0].id : "")); })
      .catch((error: Error) => { if (current) setProblem(error.message); });
    return () => { current = false; };
  }, [url, ideaId, attempt]);
  const retry = () => { setProblem(""); setAttempt((n) => n + 1); };

  if (problem) return <div className="ats-body"><p className="form-error" role="alert">{problem}</p>
    <div className="ats-row"><button type="button" className="button secondary small" onClick={retry}>Try again</button>{canGoBack && <button type="button" className="button secondary small" onClick={() => onSearch("")}>Search again</button>}</div></div>;
  if (!choices) return <div className="ats-body ats-columns" role="status" aria-label="Getting this product from CJ"><div className="ats-side"><i className="ats-ghost" /><i className="ats-ghost is-short" /></div><div className="ats-main"><i className="ats-ghost is-short" /><i className="ats-ghost" /></div></div>;
  const place = choices.targets.find((entry) => entry.id === placeId);
  const picker = <Place targets={choices.targets} value={placeId} onChange={setPlaceId} fixedName={fixed ? place?.name ?? fixedName : undefined}
    onCreated={(id) => { setPlaceId(id); setAttempt((n) => n + 1); }} />;
  return choices.product
    ? <CjForm product={choices.product} idea={choices.idea} place={place} picker={picker} canGoBack={canGoBack} onBack={() => onSearch("")} onDone={onDone} onBusy={onBusy} />
    : <IdeaForm idea={choices.idea} place={place} picker={picker} onSearch={onSearch} onDone={onDone} onBusy={onBusy} />;
}

/** Which storefront it goes to, or a first one made right here without losing the product. */
function Place({ targets, value, onChange, fixedName, onCreated }: { targets: AddTarget[]; value: string; onChange: (id: string) => void; fixedName?: string; onCreated: (id: string) => void }) {
  const [name, setName] = useState(""), [creating, setCreating] = useState(targets.length === 0), [pending, setPending] = useState(false), [error, setError] = useState("");
  const chosen = targets.find((entry) => entry.id === value);
  async function create() {
    setPending(true); setError("");
    try { const made = await api<{ id: string }>("/api/admin/site", { action: "create", name: name.trim(), mode: "catalog" }); setCreating(false); onCreated(made.id); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Please try again."); }
    finally { setPending(false); }
  }
  if (fixedName) return <div className="ats-place"><span className="ats-label">Storefront</span><p className="ats-fixed"><Store size={15} aria-hidden />{fixedName}</p></div>;
  return <div className="ats-place">
    <span className="ats-label" id="ats-place">{creating ? targets.length ? "New storefront" : "Name your first storefront" : "Storefront"}</span>
    {creating ? <>
      <form className="ats-row" onSubmit={(event) => { event.preventDefault(); if (name.trim()) void create(); }}>
        <input value={name} onChange={(event) => setName(event.target.value)} maxLength={80} placeholder="Your shop’s name" aria-labelledby="ats-place" />
        <button className="button secondary" disabled={pending || !name.trim()}>{pending ? "Creating…" : "Create"}</button>
      </form>
      <small>{targets.length ? <button type="button" className="ats-link" onClick={() => setCreating(false)}>Choose one you have</button> : "You can change the name and design it any time. This product stays right here."}</small>
    </> : <>
      <Select items={targets.map((entry) => ({ value: entry.id, label: entry.name }))} value={value || null} onValueChange={(next) => { if (next) onChange(next); }}>
        <SelectTrigger className="ats-select" aria-labelledby="ats-place"><SelectValue placeholder="Choose a storefront" /></SelectTrigger>
        <SelectContent alignItemWithTrigger={false} sideOffset={6} className={`${monaSans.variable} ats-list`}>{targets.map((entry) => <SelectItem key={entry.id} value={entry.id}>{entry.name}</SelectItem>)}</SelectContent>
      </Select>
      <small>{chosen ? `${chosen.live ? "Live" : "Draft"} storefront. ` : ""}<button type="button" className="ats-link" onClick={() => setCreating(true)}>New storefront</button></small>
    </>}
    {error && <p className="form-error" role="alert">{error}</p>}
  </div>;
}

const RULE_TEXT = { supplier: "Buyers pay the supplier’s live delivery price", free: "You pay delivery, so it’s free for buyers", rates: "Buyers pay your store’s own delivery rate" } as const;

function CjForm({ product, idea, place, picker, canGoBack, onBack, onDone, onBusy }: {
  product: CjProductDetails; idea: AddChoices["idea"]; place: AddTarget | undefined; picker: React.ReactNode; canGoBack: boolean;
  onBack: () => void; onDone: (result: Done) => void; onBusy: (busy: boolean) => void;
}) {
  const sellable = product.variants.filter((variant) => variant.stock !== 0);
  const [vids, setVids] = useState(() => new Set(sellable.slice(0, MAX_VARIANTS).map((variant) => variant.vid)));
  const [name, setName] = useState((idea?.title ?? product.name).slice(0, 120)), [words, setWords] = useState(product.description ?? "");
  const gallery = product.images?.length ? product.images : product.image ? [product.image] : [];
  const [images, setImages] = useState(() => new Set(gallery.slice(0, FIRST_PHOTOS)));
  const [price, setPrice] = useState(moneyInput(idea?.target_price)), [own, setOwn] = useState<Record<string, string>>({});
  const [all, setAll] = useState(false), [pending, setPending] = useState(false), [error, setError] = useState("");

  const rows = all ? product.variants : product.variants.slice(0, FIRST_ROWS);
  const shipping = useCjShipping(product.pid, undefined, "US", [...rows.filter((variant) => vids.has(variant.vid)), ...sellable.filter((variant) => vids.has(variant.vid)).slice(0, 1)]);
  const chosen = product.variants.filter((variant) => vids.has(variant.vid));
  const quoted = chosen.flatMap((variant) => shipping.quoteFor(variant) ?? []);
  // A store that charges set rates but has none yet starts with CJ's dearest price among these options.
  const terms = place?.rule === "rates" && place.ownRate === null && quoted.length ? { ...place, ownRate: Math.max(...quoted.map((quote) => quote.amount)) } : place;
  const priceOf = (variant: CjVariant) => parseMoney(own[variant.vid] ?? price);
  const keepOf = (variant: CjVariant) => {
    const quote = shipping.quoteFor(variant), amount = priceOf(variant);
    return quote && Number.isFinite(amount) && amount > 0 ? unitMargin(amount, variant.cost, quote.amount, charged(terms, quote)) : null;
  };
  const kept = chosen.flatMap((variant) => keepOf(variant)?.profit ?? []);
  const delivery = quoted[0];
  const toggle = (list: CjVariant[], on: boolean) => setVids((now) => { const next = new Set(now); for (const variant of list) if (on && variant.stock !== 0) next.add(variant.vid); else next.delete(variant.vid); return next; });
  /** One price for every option, from the dearest one, so none earns less than the share asked for. */
  function suggest(share: number) {
    const known = chosen.flatMap((variant) => { const quote = shipping.quoteFor(variant); return quote ? [priceFor(share, variant.cost, quote.amount, charged(terms, quote))] : []; });
    if (known.length) { setPrice(moneyInput(Math.max(...known))); setOwn({}); }
  }
  const badPrice = chosen.some((variant) => !(priceOf(variant) >= 50));
  const why = !place ? "Choose a storefront" : !chosen.length ? "Choose at least one option" : chosen.length > MAX_VARIANTS ? `Choose up to ${MAX_VARIANTS} options` : badPrice ? "Set a price" : !name.trim() ? "Name the product" : "";

  async function add() {
    if (why || !place) return;
    setPending(true); onBusy(true); setError("");
    try {
      const result = await products<AddResult>({
        action: "add", storefrontId: place.id, url: product.url, name: name.trim(), description: words, images: gallery.filter((image) => images.has(image)),
        picks: chosen.map((variant) => ({ vid: variant.vid, price: priceOf(variant) })), ...(idea ? { ideaId: idea.id } : {}), ...(place.existing ? { again: true } : {}),
      });
      onDone({ ...result, name: name.trim(), place: place.name });
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Something went wrong. Please try again."); }
    finally { setPending(false); onBusy(false); }
  }

  return <>
    <div className="ats-body ats-columns">
      <section className="ats-side" aria-label="Photos and wording">
        {canGoBack && <button type="button" className="ats-link ats-back" onClick={onBack} disabled={pending}><ArrowLeft size={14} aria-hidden />Search results</button>}
        <label>Product name<input value={name} onChange={(event) => setName(event.target.value)} maxLength={120} /></label>
        <fieldset><legend>Photos <span>{images.size} of {gallery.length} chosen{gallery.length > MAX_GALLERY ? `, up to ${MAX_GALLERY}` : ""}</span></legend>
          <div className="ats-photos">{gallery.map((image, index) => <button type="button" key={image} aria-pressed={images.has(image)} aria-label={`Photo ${index + 1}`} onClick={() => setImages((now) => { const next = new Set(now); if (!next.delete(image) && next.size < MAX_GALLERY) next.add(image); return next; })}>
            {/* eslint-disable-next-line @next/next/no-img-element -- supplier photo from CJ's own CDN */}
            <img src={image} alt="" loading="lazy" referrerPolicy="no-referrer" />{images.has(image) && <i><Check size={12} aria-hidden /></i>}
          </button>)}</div>
        </fieldset>
        <p className="ats-note"><AlertTriangle size={14} aria-hidden /><span>Use only photos and words you have the right to use. A supplier listing something doesn&apos;t give you that right, so leave out logos, celebrities and other brands&apos; pictures.</span></p>
        <label>Description <span className="optional">the supplier&apos;s words, yours to edit</span><textarea value={words} onChange={(event) => setWords(event.target.value)} maxLength={5000} rows={6} placeholder="CJ gave no description. Write your own here or later." /></label>
        <a className="ats-link" href={product.url} target="_blank" rel="noopener noreferrer">See it on CJ<ExternalLink size={12} aria-hidden /></a>
      </section>
      <section className="ats-main" aria-label="Options and price">
        <div className="ats-top">
          {picker}
          <div className="ats-price"><label className="ats-label" htmlFor="ats-price">Your price</label>
            <span className="ats-money"><i>$</i><input id="ats-price" inputMode="decimal" value={price} onChange={(event) => { setPrice(event.target.value); setOwn({}); }} placeholder="0.00" /></span>
            <small>{quoted.length ? <>To keep {[30, 40, 50].map((share) => <button type="button" key={share} className="ats-link" onClick={() => suggest(share / 100)}>{share}%</button>)}</> : shipping.problem ? "Delivery prices didn’t load" : "Getting delivery prices…"}</small></div>
        </div>
        {place?.existing && <p className="ats-note is-warning"><AlertTriangle size={14} aria-hidden /><span>{place.name} already has this product, as <Link href={`/admin/products/${place.existing.id}#product`}>{place.existing.name}</Link>. Adding it makes a second one.</span></p>}
        {product.variants.length > 1 && <div className="ats-chips">{product.optionNames.map((option) => { const values = [...new Set(product.variants.map((variant) => variant.options[option]))]; return values.length > 1 && values.length <= 24 && <div key={option} role="group" aria-label={option}><span>{option}</span>
          {values.map((value) => { const group = product.variants.filter((variant) => variant.options[option] === value), stocked = group.filter((variant) => variant.stock !== 0), on = stocked.some((variant) => vids.has(variant.vid)); return <button type="button" key={value} aria-pressed={on} disabled={!stocked.length} onClick={() => toggle(group, !on)}>{value}</button>; })}
        </div>; })}</div>}
        <div className="ats-table"><table>
          <thead><tr><th><span className="sr-only">Sell</span></th><th>Option</th><th>Cost</th><th>Delivery</th><th>Price</th><th>You keep</th></tr></thead>
          <tbody>{rows.map((variant) => {
            const on = vids.has(variant.vid), quote = shipping.quoteFor(variant), keep = on ? keepOf(variant) : null, label = Object.values(variant.options).join(" / ") || "This product";
            return <tr key={variant.vid} className={on ? "" : "is-off"}>
              <td><Checkbox checked={on} disabled={variant.stock === 0} aria-label={`Sell ${label}`} onCheckedChange={(next) => toggle([variant], next)} /></td>
              <td><span className="ats-option">
                {/* eslint-disable-next-line @next/next/no-img-element -- supplier photo from CJ's own CDN */}
                {variant.image && <img src={variant.image} alt="" loading="lazy" referrerPolicy="no-referrer" />}<span><strong>{label}</strong><small>{variant.stock === 0 ? "Sold out at CJ" : variant.stock !== null ? `${compact.format(variant.stock)} in stock` : ""}</small></span></span></td>
              <td>{dollars(variant.cost)}</td>
              <td>{!on ? "—" : quote ? <>{dollars(quote.amount)}<small>{time(quote)}</small></> : quote === null ? <small>No US delivery</small> : shipping.problem ? "—" : <Loader2 className="ats-spin" size={13} aria-label="Getting the price" />}</td>
              <td><span className="ats-money"><i>$</i><input inputMode="decimal" disabled={!on} value={own[variant.vid] ?? price} aria-label={`Price for ${label}`} onChange={(event) => setOwn((now) => ({ ...now, [variant.vid]: event.target.value }))} /></span></td>
              <td>{keep?.profit != null ? <span className={keep.profit < 0 ? "is-loss" : (keep.margin ?? 0) >= 0.3 ? "is-good" : ""}><strong>{dollars(keep.profit)}</strong><small>{Math.round((keep.margin ?? 0) * 100)}%</small></span> : "—"}</td>
            </tr>;
          })}</tbody>
        </table></div>
        {product.variants.length > FIRST_ROWS && <button type="button" className="ats-link" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${product.variants.length} options`}</button>}
        {shipping.problem && <p className="ats-note is-warning" role="alert"><AlertTriangle size={14} aria-hidden /><span>{shipping.problem} <button type="button" className="ats-link" onClick={shipping.retry}>Try again</button></span></p>}
        <p className="ats-small">What you keep is after the product, CJ&apos;s delivery and estimated card fees, before ads.</p>
      </section>
    </div>
    <footer className="ats-foot">
      <p>{error ? <span className="form-error" role="alert">{error}</span> : place ? <><Truck size={15} aria-hidden /><span>{place.rule === "rates" && place.ownRate === null ? "Buyers pay a set delivery rate, from CJ’s price today" : RULE_TEXT[place.rule]}{delivery ? `, ${dollars(charged(terms, delivery))}${time(delivery) ? ` in about ${time(delivery)} plus your processing time` : ""}` : ""}.{kept.length > 0 ? ` You keep ${kept.length > 1 && Math.min(...kept) !== Math.max(...kept) ? `${dollars(Math.min(...kept))} to ${dollars(Math.max(...kept))}` : dollars(kept[0])} a sale.` : ""}</span></> : null}</p>
      <button type="button" className="button primary" onClick={add} disabled={!!why || pending}>{pending ? <><Loader2 className="ats-spin" size={16} aria-hidden />Copying photos and options…</> : why || <>Add {chosen.length > 1 ? `${chosen.length} options` : "it"} as a draft<ArrowRight size={16} aria-hidden /></>}</button>
    </footer>
  </>;
}

/** An idea with no CJ product behind it: found elsewhere, or a digital one. */
function IdeaForm({ idea, place, picker, onSearch, onDone, onBusy }: { idea: AddChoices["idea"]; place: AddTarget | undefined; picker: React.ReactNode; onSearch: (words: string) => void; onDone: (result: Done) => void; onBusy: (busy: boolean) => void }) {
  const [pending, setPending] = useState(false), [error, setError] = useState("");
  if (!idea) return <div className="ats-body"><p className="ats-empty">This idea is no longer on your board.</p></div>;
  const digital = idea.kind === "digital", numbers = unitEconomics(idea);
  async function add() {
    if (!place || !idea) return;
    setPending(true); onBusy(true); setError("");
    try { onDone({ ...await products<{ productId: string; storefrontId: string }>({ action: "add-idea", ideaId: idea.id, storefrontId: place.id }), name: idea.title, place: place.name }); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Something went wrong. Please try again."); }
    finally { setPending(false); onBusy(false); }
  }
  return <>
    <div className="ats-body ats-idea">
      <div className="ats-idea-card"><strong>{idea.title}</strong>
        <dl><div><dt>Your price</dt><dd>{idea.target_price === null ? "Not set" : dollars(idea.target_price)}</dd></div>{!digital && <div><dt>Product cost</dt><dd>{idea.supplier ? dollars(idea.supplier.cost) : "Not set"}</dd></div>}<div><dt>You keep</dt><dd>{numbers ? dollars(numbers.profit) : "—"}</dd></div></dl>
        <p>{digital ? "Makes a draft download with this name and price. You add the file and cover next." : "This idea isn’t linked to a CJ product, so the draft starts with its name, price and supplier. You add photos, options and a delivery rate next."}</p>
        {!digital && <button type="button" className="button secondary small" onClick={() => onSearch(idea.title.slice(0, 100))}><Search size={14} aria-hidden />Find it on CJ instead</button>}
      </div>
      {picker}
    </div>
    <footer className="ats-foot"><p>{error && <span className="form-error" role="alert">{error}</span>}</p>
      <button type="button" className="button primary" onClick={add} disabled={!place || pending}>{pending ? <><Loader2 className="ats-spin" size={16} aria-hidden />Adding…</> : place ? <>Add as a draft<ArrowRight size={16} aria-hidden /></> : "Choose a storefront"}</button></footer>
  </>;
}

function Added({ result, inStorefront, onAnother, onClose }: { result: Done; inStorefront: boolean; onAnother: () => void; onClose: () => void }) {
  // Options packed differently each need CJ's price. CJ answers about one a second, so the rest continue here.
  const [left, setLeft] = useState(result.remaining ?? 0), [next, setNext] = useState(result.next ?? 0), [stopped, setStopped] = useState(false);
  useEffect(() => {
    if (!left || stopped) return;
    let current = true;
    supplierCall<{ remaining: number; next?: number }>({ action: "record-costs", productId: result.productId, mode: "missing", start: next })
      .then((answer) => { if (current) { setNext(answer.next ?? 0); setLeft(answer.remaining < left ? answer.remaining : 0); } })
      .catch(() => { if (current) setStopped(true); });
    return () => { current = false; };
  }, [left, next, stopped, result.productId]);
  const missing = result.missing ?? [];
  return <div className="ats-body ats-done">
    <CircleCheck size={38} aria-hidden />
    <h3>{result.name}</h3>
    <p>Saved as a draft in {result.place}{result.photos ? ` with ${result.photos} photo${result.photos === 1 ? "" : "s"}` : ""}. Its seller, returns and delivery come from the storefront.</p>
    {!!result.photosMissed && <p className="ats-small">{result.photosMissed} photo{result.photosMissed === 1 ? "" : "s"} couldn&apos;t be copied from CJ. You can add them in the editor.</p>}
    {left > 0 && <p className="ats-small" role="status">{stopped ? "Some costs are still missing. Open the product’s CJ panel to get them." : <><Loader2 className="ats-spin" size={13} aria-hidden /> Getting costs for {left} more option{left === 1 ? "" : "s"}…</>}</p>}
    {missing.length > 0 && <div className="ats-missing"><strong>Before you can publish it</strong><ul>{missing.map((line) => <li key={line}>{line}</li>)}</ul>{missing.some((line) => /store details/i.test(line)) && <Link className="ats-link" href={`/admin/site/${result.storefrontId}?step=details`}>Fill in store details once<ArrowRight size={13} aria-hidden /></Link>}</div>}
    <div className="ats-row">
      <Link className="button primary" href={`/admin/products/${result.productId}#product`}>Review and publish<ArrowRight size={16} aria-hidden /></Link>
      {inStorefront ? <button type="button" className="button secondary" onClick={onClose}>Back to the storefront</button> : <Link className="button secondary" href={`/admin/site/${result.storefrontId}?step=products`}>Open the storefront</Link>}
      <button type="button" className="ats-link" onClick={onAnother}>Find another product</button>
    </div>
  </div>;
}

/** A draft single-product store joins a storefront. */
export function MoveToStorefront({ productId, onMoved, onClose }: { productId: string; onMoved: (storefrontId: string, name: string) => void; onClose: () => void }) {
  const [targets, setTargets] = useState<AddTarget[] | null>(null), [value, setValue] = useState(""), [pending, setPending] = useState(false), [error, setError] = useState(""), [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    products<AddChoices>({ action: "choices" }).then((result) => { if (current) { setTargets(result.targets); setValue((now) => now || (result.targets.length === 1 ? result.targets[0].id : "")); } })
      .catch((failure: Error) => { if (current) setError(failure.message); });
    return () => { current = false; };
  }, [attempt]);
  const place = targets?.find((entry) => entry.id === value);
  async function move() {
    if (!place) return;
    setPending(true); setError("");
    try { await products({ action: "move", productId, storefrontId: place.id }); onMoved(place.id, place.name); }
    catch (failure) { setError(failure instanceof Error ? failure.message : "Please try again."); setPending(false); }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !pending) onClose(); }}>
    <DialogContent overlayClassName="ats-overlay" className={`${monaSans.variable} ats-dialog is-small`}>
      <header className="ats-head"><DialogTitle>Move to a storefront</DialogTitle><DialogDescription>The draft keeps its page, photos, options and prices, and leaves your single-product stores. It takes the storefront&apos;s design and store details.</DialogDescription></header>
      <div className="ats-body">{targets ? <Place targets={targets} value={value} onChange={setValue} onCreated={(id) => { setValue(id); setAttempt((n) => n + 1); }} /> : !error && <i className="ats-ghost is-short" role="status" aria-label="Loading your storefronts" />}{error && <p className="form-error" role="alert">{error}</p>}</div>
      <footer className="ats-foot"><p /><button type="button" className="button primary" disabled={!place || pending} onClick={move}>{pending ? "Moving…" : place ? `Move to ${place.name}` : "Choose a storefront"}</button></footer>
    </DialogContent>
  </Dialog>;
}
