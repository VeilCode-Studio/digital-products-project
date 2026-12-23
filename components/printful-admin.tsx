"use client";
/* eslint-disable @next/next/no-img-element -- Printful catalogue images, mockups and the artwork preview come from Printful's CDN and signed storage URLs, sized by CSS. */
/* eslint-disable @next/next/no-html-link-for-pages -- /api/admin/printful/connect is a route handler that redirects to Printful, so it needs a full page load. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowLeft, ArrowRight, CalendarCheck, Check, CreditCard, ExternalLink, LoaderCircle, Palette, Plug, Printer, Radio, RefreshCw, Search, ShieldCheck, Shirt, Sparkles, Store, TriangleAlert, Truck, Unplug,
} from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { PrintfulArtwork, type Art, type UploadTarget } from "@/components/printful-artwork";
import { marginBothWays, unitMargin, type DeliveryTerms } from "@/lib/unit-margin";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { PrintfulOverview } from "@/lib/printful";
import {
  MAX_MOCKUP_COLORS, MAX_PRINTFUL_VARIANTS, positionFor, suggestedPrice,
  type CatalogCategory, type CatalogProductDetail, type CatalogProductSummary, type Mockup, type PrintArea, type PrintfulShippingQuote, type PrintfulShippingQuotes,
} from "@/lib/printful-shared";
import { COUNTRY_NAMES, SHIP_COUNTRIES, inCountry, type ShipCountry } from "@/lib/shipping-countries";

export type StorefrontOption = { id: string; name: string };

const money = (cents: number | null, currency: string | null = "usd") =>
  cents === null ? "—" : new Intl.NumberFormat("en", { style: "currency", currency: (currency ?? "usd").toUpperCase() }).format(cents / 100);
const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const response = await fetch("/api/admin/printful", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error || json.message || "Something went wrong. Please try again.");
  return json as T;
}

/** `start`: open the builder on a catalogue category or product, e.g. from a Pinterest trend's "Make it with Printful". */
export type BuilderStart = { category: number | null; product: number | null } | null;

export function PrintfulAdmin({ initial, notice, storefronts, start = null }: { initial: PrintfulOverview; notice: { kind: "ok" | "error" | "declined"; message: string } | null; storefronts: StorefrontOption[]; start?: BuilderStart }) {
  const [overview, setOverview] = useState(initial);
  const [tab, setTab] = useState<"build" | "orders" | "products">(initial.orders.some((o) => ["error", "failed", "draft"].includes(o.status)) ? "orders" : "build");
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  useEffect(() => {
    if (!notice) return;
    if (notice.kind === "ok") toast.success(notice.message); else toast.error(notice.message);
    window.history.replaceState(null, "", "/admin/printful");
  }, [notice]);

  async function act(action: string, extra: Record<string, unknown> = {}, label = action) {
    setBusy(label);
    try { setOverview(await call<PrintfulOverview>({ action, ...extra })); return true; }
    catch (error) { toast.error((error as Error).message); return false; }
    finally { setBusy(null); }
  }

  const c = overview.connection;
  if (!overview.configured) {
    return <section className="workspace-panel" role="status"><span className="eyebrow">COMING SOON</span><h2>Printful isn&apos;t switched on yet</h2><p className="muted">PodStore is finishing its Printful set-up. Check back shortly.</p></section>;
  }
  if (!c) return <ConnectHero />;

  return (
    <>
      <section className={`workspace-panel pf-status${c.status === "reconnect" ? " is-warning" : ""}`}>
        <div className="pf-status-main">
          <span className="pf-status-icon" aria-hidden="true">
            <Printer />
            <span className={`pf-status-badge${c.status === "connected" ? " is-ok" : ""}`}>{c.status === "connected" ? <Check /> : <TriangleAlert />}</span>
          </span>
          <div className="pf-status-text">
            <strong>{c.status === "connected" ? "Connected to Printful" : "Printful needs you to connect again"}</strong>
            <div className="pf-status-chips">
              <span className="pf-chip"><Store aria-hidden="true" /> {c.storeName || "Your Printful store"}</span>
              <span className="pf-chip"><CalendarCheck aria-hidden="true" /> Connected {when(c.connectedAt)}</span>
              {c.status === "connected" && (c.webhooks
                ? <span className="pf-chip is-live"><Radio aria-hidden="true" /> Live tracking updates</span>
                : <span className="pf-chip"><Radio aria-hidden="true" /> Tracking checked daily</span>)}
            </div>
            {c.lastError && c.status === "reconnect" && <small className="pf-error"><TriangleAlert size={13} aria-hidden="true" /> {c.lastError}</small>}
          </div>
        </div>
        <div className="pf-status-actions">
          <label className="pf-switch">
            <input type="checkbox" role="switch" checked={c.holdOrders} disabled={!!busy} onChange={(e) => void act("hold", { hold: e.target.checked }, "hold")} />
            <span className="pf-switch-text">
              <b>Hold orders for my approval</b>
              <small>{c.holdOrders ? "You send each order to Printful yourself." : "Paid orders go to Printful straight away."}</small>
            </span>
          </label>
          <div className="pf-status-buttons">
            {c.status === "reconnect" && <a className="action-btn is-primary" href="/api/admin/printful/connect"><Plug aria-hidden="true" /> Connect again</a>}
            <button type="button" className="action-btn is-neutral pf-disconnect" onClick={() => setConfirmDisconnect(true)}><Unplug aria-hidden="true" /> Disconnect</button>
          </div>
        </div>
      </section>

      <div className="pf-tabs" role="tablist" aria-label="Printful">
        {([["build", "Make a product"], ["orders", `Orders${overview.orders.length ? ` (${overview.orders.length})` : ""}`], ["products", `Your Printful products${overview.products.length ? ` (${overview.products.length})` : ""}`]] as const).map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} className={tab === key ? "is-active" : ""} onClick={() => setTab(key)}>{label}</button>
        ))}
      </div>

      {/* Kept mounted while hidden, so switching tabs keeps the catalogue and any design in progress. */}
      <div hidden={tab !== "build"}><Builder storefronts={storefronts} disabled={c.status !== "connected"} onCreated={() => void act("overview")} start={start} /></div>
      {tab === "orders" && <Orders overview={overview} busy={busy} act={act} />}
      {tab === "products" && (
        <section className="workspace-panel">
          {overview.products.length ? (
            <ul className="pf-list">{overview.products.map((p) => (
              <li key={p.id}><span><strong>{p.name}</strong><small>{p.status === "published" ? "Published" : "Draft"}</small></span><Link className="action-btn is-neutral" href={`/admin/products/${p.id}`}>Edit</Link></li>
            ))}</ul>
          ) : <p className="muted">Products you make here appear in this list. They also show with your other products.</p>}
        </section>
      )}

      <AlertDialog open={confirmDisconnect} onOpenChange={setConfirmDisconnect}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect Printful?</AlertDialogTitle>
            <AlertDialogDescription>New orders won&apos;t be sent to Printful until you connect again; you&apos;d order them yourself. Orders already at Printful carry on there. Your products and their designs are kept.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep connected</AlertDialogCancel>
            <AlertDialogAction className="action-btn is-danger" onClick={() => void act("disconnect", {}, "disconnect")}>Disconnect</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function ConnectHero() {
  return (
    <section className="workspace-panel pf-hero">
      <div className="pf-hero-copy">
        <span className="pf-kicker"><Printer aria-hidden="true" /> Print on demand · free on every plan</span>
        <h2>Sell your designs on tees, hoodies and mugs, with no stock to buy or parcels to pack.</h2>
        <p className="pf-lede">Connect your Printful account once. You make the product here, your customer pays you, and Printful prints and ships it for you.</p>
        <ol className="pf-how">
          <li>
            <span className="pf-how-icon"><Palette aria-hidden="true" /></span>
            <div><strong>Make it here</strong><small>Choose a product from Printful&apos;s catalogue, add your artwork and set your price.</small></div>
          </li>
          <li>
            <span className="pf-how-icon"><CreditCard aria-hidden="true" /></span>
            <div><strong>Your customer pays you</strong><small>The order goes to Printful straight away, or waits until you approve it.</small></div>
          </li>
          <li>
            <span className="pf-how-icon"><Truck aria-hidden="true" /></span>
            <div><strong>Printful prints and ships it</strong><small>Printful charges you its cost for each order. Your customer gets tracking by email.</small></div>
          </li>
        </ol>
        <div className="pf-cta">
          <a className="action-btn is-primary pf-cta-main" href="/api/admin/printful/connect"><Plug aria-hidden="true" /> Connect Printful <ArrowRight aria-hidden="true" /></a>
          <a className="pf-cta-alt" href="https://www.printful.com/auth/register" target="_blank" rel="noopener noreferrer">New to Printful? Create a free account <ExternalLink aria-hidden="true" /></a>
        </div>
        <p className="pf-trust"><ShieldCheck aria-hidden="true" /> You approve PodStore on Printful&apos;s own site. We never see your Printful password, and you can disconnect at any time.</p>
      </div>

      <div className="pf-hero-art" aria-hidden="true">
        <div className="pf-art-link"><span>PodStore</span><i /><span>Printful</span></div>
        <div className="pf-art-card">
          <div className="pf-art-product"><Shirt strokeWidth={1.2} /><span className="pf-art-print" /></div>
          <div className="pf-art-meta">
            <strong>Your design tee</strong>
            <span>S · M · L · XL · 4 colours</span>
          </div>
          <dl className="pf-art-money">
            <div><dt>You charge</dt><dd>$24.99</dd></div>
            <div><dt>Printful&apos;s cost</dt><dd>−$13.50</dd></div>
            <div className="is-keep"><dt>You keep</dt><dd>$11.49</dd></div>
          </dl>
          <small className="pf-art-example">Example. You see the real costs while you make each product.</small>
        </div>
        <div className="pf-art-toast"><span className="pf-dot is-ok" /><div><strong>Shipped by Printful</strong><small>Tracking emailed to your customer</small></div></div>
      </div>
    </section>
  );
}

function Orders({ overview, busy, act }: { overview: PrintfulOverview; busy: string | null; act: (a: string, e?: Record<string, unknown>, l?: string) => Promise<boolean> }) {
  if (!overview.orders.length) return <section className="workspace-panel"><p className="muted">Orders with Printful products show here once customers buy them, with where each one is at Printful.</p></section>;
  return (
    <section className="workspace-panel">
      <ul className="pf-list pf-orders">
        {overview.orders.map((o) => {
          const problem = ["error", "failed"].includes(o.status);
          return (
            <li key={o.id} className={problem ? "is-problem" : ""}>
              <span>
                <strong>{o.customer ?? "Customer"} · {money(o.total, o.currency)}</strong>
                <small>{when(o.createdAt)}{o.printfulId ? ` · Printful #${o.printfulId}` : ""}</small>
                {o.error && problem && <small className="pf-error"><TriangleAlert size={13} aria-hidden="true" /> {o.error}</small>}
              </span>
              <span className={`pf-badge is-${o.status}`}>{o.label}</span>
              <span className="pf-row-actions">
                {o.status === "draft" && <button type="button" className="action-btn is-primary" disabled={!!busy} onClick={() => void act("approve", { orderId: o.id }, `a${o.id}`)}>{busy === `a${o.id}` ? <LoaderCircle className="spin" size={15} /> : <Check size={15} />} Send to Printful</button>}
                {problem && <button type="button" className="action-btn is-primary" disabled={!!busy} onClick={() => void act("retry", { orderId: o.id }, `r${o.id}`)}>{busy === `r${o.id}` ? <LoaderCircle className="spin" size={15} /> : <RefreshCw size={15} />} Retry</button>}
                {o.printfulId && !problem && o.status !== "draft" && <button type="button" className="action-btn is-neutral" disabled={!!busy} onClick={() => void act("sync", { orderId: o.id }, `s${o.id}`)} aria-label="Check for updates"><RefreshCw size={15} className={busy === `s${o.id}` ? "spin" : ""} /></button>}
                <Link className="action-btn is-neutral" href={`/admin/fulfillment?status=${o.fulfillment ?? "needs_ordering"}#order-${o.id}`}>Open in Fulfilment</Link>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/*
 * The Printful catalogue barely changes, so the builder keeps what it has fetched: in memory for moves between tabs
 * and pages in this visit, and in sessionStorage so a reload or a return later in the session shows it at once.
 * Anything older than CATALOG_FRESH_MS is still shown straight away and refreshed quietly behind it.
 */
type CatalogPage = { products: CatalogProductSummary[]; next: number | null; at: number };
const CATALOG_FRESH_MS = 30 * 60_000;
const CATALOG_KEY = "podstore:printful-catalog:v1";
const catalogMemory: { loaded: boolean; categories: CatalogCategory[] | null; categoriesAt: number; category: number | null; pages: Partial<Record<string, CatalogPage>>; details: Map<number, CatalogProductDetail> } =
  { loaded: false, categories: null, categoriesAt: 0, category: null, pages: {}, details: new Map() };
const pageKey = (category: number | null) => String(category ?? "all");

function catalogCache() {
  if (!catalogMemory.loaded && typeof window !== "undefined") {
    catalogMemory.loaded = true;
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(CATALOG_KEY) ?? "null") as Pick<typeof catalogMemory, "categories" | "categoriesAt" | "category" | "pages"> | null;
      if (saved) Object.assign(catalogMemory, { categories: saved.categories, categoriesAt: saved.categoriesAt, category: saved.category, pages: saved.pages ?? {} });
    } catch { /* storage blocked or damaged: start empty */ }
  }
  return catalogMemory;
}
function saveCatalog() {
  const { categories, categoriesAt, category, pages } = catalogMemory;
  try { window.sessionStorage.setItem(CATALOG_KEY, JSON.stringify({ categories, categoriesAt, category, pages })); }
  catch { /* full or blocked: the in-memory copy still works */ }
}

function Builder({ storefronts, disabled, onCreated, start }: { storefronts: StorefrontOption[]; disabled: boolean; onCreated: () => void; start: BuilderStart }) {
  const startCategory = () => (start?.category !== undefined && start?.category !== null ? start.category : catalogCache().category);
  const [categories, setCategories] = useState<CatalogCategory[]>(() => catalogCache().categories ?? []);
  const [category, setCategory] = useState<number | null>(startCategory);
  const [page, setPage] = useState<CatalogPage | null>(() => catalogCache().pages[pageKey(startCategory())] ?? null);
  const [loading, setLoading] = useState<boolean>(() => !disabled && !catalogCache().pages[pageKey(startCategory())]);
  const [query, setQuery] = useState("");
  const [detail, setDetail] = useState<CatalogProductDetail | null>(null);
  const [opening, setOpening] = useState<number | null>(null);
  const wanted = useRef(category);

  async function fetchPage(offset: number, cat: number | null, quiet = false) {
    if (!quiet) setLoading(true);
    try {
      const result = await call<{ products: CatalogProductSummary[]; next: number | null }>({ action: "catalog", offset, categoryId: cat });
      const cache = catalogCache();
      const before = offset > 0 ? cache.pages[pageKey(cat)] : undefined;
      const merged: CatalogPage = { products: before ? [...before.products, ...result.products.filter((p) => !before.products.some((b) => b.id === p.id))] : result.products, next: result.next, at: before?.at ?? Date.now() };
      cache.pages[pageKey(cat)] = merged;
      saveCatalog();
      if (wanted.current === cat) setPage(merged);
      return merged;
    } catch (error) { if (!quiet) toast.error((error as Error).message); return null; }
    finally { if (!quiet) setLoading(false); }
  }

  // First visit fetches; later visits show the saved copy and refresh it only when it has gone stale.
  useEffect(() => {
    if (disabled) return;
    const cache = catalogCache();
    if (!cache.categories || Date.now() - cache.categoriesAt > CATALOG_FRESH_MS) {
      void call<{ categories: CatalogCategory[] }>({ action: "categories" })
        .then((r) => { cache.categories = r.categories; cache.categoriesAt = Date.now(); saveCatalog(); setCategories(r.categories); })
        .catch(() => {});
    }
    const saved = cache.pages[pageKey(wanted.current)];
    if (!saved) {
      void call<{ products: CatalogProductSummary[]; next: number | null }>({ action: "catalog", offset: 0, categoryId: wanted.current })
        .then((r) => { const fresh = { ...r, at: Date.now() }; cache.pages[pageKey(wanted.current)] = fresh; saveCatalog(); setPage(fresh); })
        .catch((error: Error) => toast.error(error.message))
        .finally(() => setLoading(false));
    } else if (Date.now() - saved.at > CATALOG_FRESH_MS) {
      delete cache.pages[pageKey(wanted.current)];
      void fetchPage(0, wanted.current, true);
    }
  }, [disabled]);

  // A deep link to one product opens it once the builder is ready.
  const startProduct = start?.product ?? null;
  useEffect(() => {
    if (disabled || !startProduct) return;
    void Promise.resolve().then(() => open(startProduct));
  }, [disabled, startProduct]);

  function chooseCategory(cat: number | null) {
    wanted.current = cat;
    setCategory(cat);
    const cache = catalogCache();
    cache.category = cat;
    saveCatalog();
    const saved = cache.pages[pageKey(cat)];
    setPage(saved ?? null);
    if (!saved) void fetchPage(0, cat);
    else if (Date.now() - saved.at > CATALOG_FRESH_MS) { delete cache.pages[pageKey(cat)]; void fetchPage(0, cat, true); }
  }

  // Searching covers the whole category: the pages not fetched yet are fetched (and kept) behind the search.
  const searching = query.trim().length > 0;
  useEffect(() => {
    if (!searching || disabled || !page || page.next === null || loading) return;
    void fetchPage(page.next, wanted.current);
  }, [searching, page, loading, disabled]);

  async function open(id: number) {
    const cached = catalogCache().details.get(id);
    if (cached) { setDetail(cached); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    setOpening(id);
    try {
      const fresh = await call<CatalogProductDetail>({ action: "product", id });
      catalogCache().details.set(id, fresh);
      setDetail(fresh);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (error) { toast.error((error as Error).message); }
    finally { setOpening(null); }
  }

  const products = page?.products ?? [];
  const top = categories.filter((c) => c.parentId === null || !categories.some((p) => p.id === c.parentId));
  const categoryItems = [{ value: "all", label: "All categories" }, ...top.map((cat) => ({ value: String(cat.id), label: cat.title }))];
  const needle = query.trim().toLowerCase();
  const shown = needle ? products.filter((p) => `${p.name} ${p.brand ?? ""} ${p.model ?? ""}`.toLowerCase().includes(needle)) : products;

  if (disabled) return <section className="workspace-panel"><p className="muted">Connect Printful again to make products.</p></section>;
  if (detail) return <Designer detail={detail} storefronts={storefronts} onBack={() => setDetail(null)} onCreated={onCreated} />;
  return (
    <section className="workspace-panel">
      <div className="pf-head"><span className="pf-step">Step 1 of 4</span><h2>Choose a product</h2><p className="muted">Everything here ships to US customers. Open one to add your artwork.</p></div>
      <div className="pf-filters">
        <label className="pf-search">
          <Search aria-hidden="true" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search products, brands or models" aria-label="Search products" />
        </label>
        <Select items={categoryItems} value={category === null ? "all" : String(category)} onValueChange={(next) => { if (next !== null) chooseCategory(next === "all" ? null : Number(next)); }}>
          <SelectTrigger aria-label="Category" className="pf-cat-trigger"><SelectValue /></SelectTrigger>
          <SelectContent>{categoryItems.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      {searching && <p className="pf-hint pf-search-note">{shown.length} match{shown.length === 1 ? "" : "es"}{page?.next !== null && page ? " so far, still looking…" : ""}</p>}
      <div className="pf-grid">
        {shown.map((p) => (
          <button key={p.id} type="button" className="pf-product" onClick={() => void open(p.id)} disabled={opening !== null}>
            <span className="pf-product-image">{p.image ? <img src={p.image} alt="" loading="lazy" /> : <Printer size={28} />}{opening === p.id && <LoaderCircle className="spin pf-product-spin" size={22} />}</span>
            <strong>{p.name}</strong>
            <small>{[p.brand, p.model].filter(Boolean).join(" · ") || `${p.variantCount} options`}</small>
          </button>
        ))}
      </div>
      {!shown.length && !loading && page && page.next === null && <p className="muted">No products match. Try another category or search.</p>}
      <div className="pf-more">
        {loading ? <LoaderCircle className="spin" size={20} aria-label="Loading" /> : !searching && page && page.next !== null && <button type="button" className="action-btn is-neutral" onClick={() => void fetchPage(page.next ?? 0, wanted.current)}>Load more</button>}
      </div>
    </section>
  );
}

const COUNTRY_ITEMS = SHIP_COUNTRIES.map((code) => ({ value: code, label: COUNTRY_NAMES[code] }));
const deliveryDays = ({ minDays, maxDays }: PrintfulShippingQuote) =>
  minDays === null || maxDays === null ? null : minDays === maxDays ? `${minDays} day${minDays === 1 ? "" : "s"}` : `${minDays}–${maxDays} days`;

/** Printful's live delivery price for one of each variant to a country. Prices already fetched are kept. */
function usePrintfulShipping(country: ShipCountry, variantIds: number[]) {
  const [quotes, setQuotes] = useState<Record<string, PrintfulShippingQuote | null>>({});
  const [paidBy, setPaidBy] = useState<Partial<Record<ShipCountry, DeliveryTerms>>>({});
  const [failed, setFailed] = useState<{ batch: string; message: string } | null>(null);
  // A few at a time; the rest follow once these are in.
  const batch = variantIds.filter((id) => !(`${country}:${id}` in quotes)).slice(0, 12).join(",");
  const problem = batch && failed?.batch === `${country}:${batch}` ? failed.message : null;
  useEffect(() => {
    if (!batch || problem) return;
    let current = true;
    call<PrintfulShippingQuotes>({ action: "shipping", country, variantIds: batch.split(",").map(Number) })
      .then((result) => {
        setQuotes((all) => ({ ...all, ...Object.fromEntries(Object.entries(result.quotes).map(([id, quote]) => [`${country}:${id}`, quote])) }));
        setPaidBy((all) => ({ ...all, [country]: { paidBy: result.paidBy, ownRate: result.ownRate } }));
      })
      .catch((error: Error) => { if (current) setFailed({ batch: `${country}:${batch}`, message: error.message }); });
    return () => { current = false; };
  }, [country, batch, problem]);
  return { quoteFor: (id: number) => quotes[`${country}:${id}`], paidBy: paidBy[country]?.paidBy, terms: paidBy[country], problem, retry: () => setFailed(null) };
}

const SHIPPING_NOTE: Record<PrintfulShippingQuotes["paidBy"], (place: string) => React.ReactNode> = {
  buyer: () => <>Your customer pays the live price at checkout.</>,
  store: (place) => <>You&apos;ve made delivery to {place} free, so you pay this, and it comes off your margin.</>,
  "own-rate": () => <>US customers pay the shipping rate you set yourself, and you pay Printful this one. To charge Printful&apos;s price, turn on supplier prices in <Link href="/admin/settings">Store settings</Link>.</>,
  off: (place) => <>You don&apos;t deliver to {place} yet. Switch it on in <Link href="/admin/settings">Store settings</Link>.</>,
};

function Designer({ detail, storefronts, onBack, onCreated }: { detail: CatalogProductDetail; storefronts: StorefrontOption[]; onBack: () => void; onCreated: () => void }) {
  const techniques = useMemo(() => [...new Set(detail.areas.map((a) => a.technique))], [detail]);
  const defaultTech = detail.product.techniques.find((t) => t.isDefault && techniques.includes(t.key))?.key ?? techniques[0] ?? "dtg";
  const [technique, setTechnique] = useState(defaultTech);
  const areas = useMemo(() => detail.areas.filter((a) => a.technique === technique), [detail, technique]);
  const [placement, setPlacement] = useState(areas[0]?.placement ?? "front");
  const [art, setArt] = useState<Record<string, Art>>({});
  const [uploading, setUploading] = useState(false);
  const colors = useMemo(() => [...new Map(detail.variants.filter((v) => v.color).map((v) => [v.color!, v.colorCode])).entries()], [detail]);
  const sizes = useMemo(() => [...new Set(detail.variants.map((v) => v.size).filter(Boolean) as string[])], [detail]);
  const [pickedColors, setPickedColors] = useState<string[]>(colors.slice(0, 1).map(([c]) => c));
  const [pickedSizes, setPickedSizes] = useState<string[]>(sizes);
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [mockups, setMockups] = useState<Mockup[]>([]);
  const [mocking, setMocking] = useState(false);
  const [name, setName] = useState(detail.product.name.replace(/\s*\|.*$/, ""));
  const [tagline, setTagline] = useState("");
  const [storefront, setStorefront] = useState<string>(storefronts.length === 1 ? storefronts[0].id : "");
  // Lists open inside the page rather than on <body>, so they keep the admin's font.
  const [listHost, setListHost] = useState<HTMLElement | null>(null);
  const findHost = useCallback((node: HTMLElement | null) => setListHost(node?.closest<HTMLElement>(".pf-root") ?? null), []);
  const [shipCountry, setShipCountry] = useState<ShipCountry>("US");
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<string | null>(null);

  const area: PrintArea | undefined = areas.find((a) => a.placement === placement) ?? areas[0];
  const placed = Object.entries(art).filter(([key]) => areas.some((a) => a.placement === key));
  const extra = placed.slice(1).reduce((sum, [key]) => sum + (detail.placementPrices[key] ?? 0), 0);
  const chosen = detail.variants.filter((v) => (!colors.length || (v.color && pickedColors.includes(v.color))) && (!sizes.length || (v.size && pickedSizes.includes(v.size))));
  const costOf = (id: number) => (detail.prices[id]?.[technique] ?? Object.values(detail.prices[id] ?? {})[0] ?? 0) + extra;
  const sizeKey = (v: { size: string | null }) => v.size ?? "One size";
  const sizeRows = [...new Map(chosen.map((v) => [sizeKey(v), v])).values()].map((v) => {
    const cost = Math.max(...chosen.filter((x) => sizeKey(x) === sizeKey(v)).map((x) => costOf(x.id)));
    return { size: sizeKey(v), cost, price: prices[sizeKey(v)] ?? suggestedPrice(cost), variantId: chosen.find((x) => sizeKey(x) === sizeKey(v))!.id };
  });
  const shipping = usePrintfulShipping(shipCountry, sizeRows.map((r) => r.variantId));
  const shown = sizeRows.flatMap((r) => shipping.quoteFor(r.variantId) ?? []);
  const storefrontItems = [{ value: "standalone", label: "A standalone product" }, ...storefronts.map((s) => ({ value: s.id, label: s.name }))];

  function changeArt(key: string, next: Art | null) {
    setArt((all) => {
      const rest = { ...all };
      if (next) rest[key] = next; else delete rest[key];
      return rest;
    });
    setMockups([]);
  }

  const designPlacements = () => placed.map(([key, a]) => {
    const target = areas.find((x) => x.placement === key)!;
    return { placement: key, url: a.url, position: positionFor(target, a.scale, a.offset, a.height / a.width) };
  });

  async function makeMockups() {
    const ids = pickedColors.slice(0, MAX_MOCKUP_COLORS).map((color) => chosen.find((v) => v.color === color)?.id).filter(Boolean) as number[];
    const variantIds = ids.length ? ids : chosen.slice(0, 1).map((v) => v.id);
    if (!variantIds.length) { toast.error("Choose at least one colour and size."); return; }
    setMocking(true); setMockups([]);
    try {
      const { taskId } = await call<{ taskId: number }>({ action: "mockups", catalogProductId: detail.product.id, variantIds, technique, placements: designPlacements() });
      for (let attempt = 0; attempt < 40; attempt += 1) {
        await new Promise((r) => setTimeout(r, 3500));
        const result = await call<{ status: string; mockups: Mockup[]; problem: string | null }>({ action: "mockup", taskId });
        if (result.status === "completed") { setMockups(result.mockups); if (!result.mockups.length) toast.error("Printful made no mockups. Try another print area."); return; }
        if (result.status === "failed") throw new Error(result.problem ?? "Printful couldn't make the mockups. Check the artwork and try again.");
      }
      throw new Error("Printful is taking a while. Try making the mockups again in a minute.");
    } catch (error) { toast.error((error as Error).message); }
    finally { setMocking(false); }
  }

  async function create() {
    setCreating(true);
    try {
      const priceFor = (size: string) => sizeRows.find((r) => r.size === size)?.price ?? 0;
      const result = await call<{ productId: string }>({
        action: "create", catalogProductId: detail.product.id, technique, placements: designPlacements(), name, tagline,
        storefrontId: storefront || null, mockups: mockups.slice(0, 12),
        variants: chosen.map((v) => ({ id: v.id, price: priceFor(sizeKey(v)) })),
      });
      setCreated(result.productId);
      onCreated();
      toast.success("Your product is ready as a draft.");
    } catch (error) { toast.error((error as Error).message); }
    finally { setCreating(false); }
  }

  if (created) return (
    <section className="workspace-panel pf-done">
      <Sparkles size={28} aria-hidden="true" />
      <h2>{name} is ready as a draft</h2>
      <p className="muted">Check the page, choose its shipping rates, then publish it. Orders for it go to Printful automatically.</p>
      <div className="pf-done-actions">
        <Link className="action-btn is-primary" href={`/admin/products/${created}`}>Open in the editor</Link>
        <button type="button" className="action-btn is-neutral" onClick={onBack}>Make another</button>
      </div>
    </section>
  );

  const tooMany = chosen.length > MAX_PRINTFUL_VARIANTS;

  return (
    <section className="workspace-panel pf-designer" ref={findHost}>
      <button type="button" className="pf-back" onClick={onBack}><ArrowLeft size={15} aria-hidden="true" /> All products</button>
      <div className="pf-designer-head">
        {detail.product.image && <img src={detail.product.image} alt="" />}
        <div><span className="eyebrow">{[detail.product.brand, detail.product.model].filter(Boolean).join(" · ")}</span><h2>{detail.product.name}</h2></div>
      </div>

      <div className="pf-section">
        <h3><span>2</span> Your artwork</h3>
        {techniques.length > 1 && (
          <div className="pf-chips" role="radiogroup" aria-label="Print technique">
            {techniques.map((t) => <button key={t} type="button" role="radio" disabled={uploading} aria-checked={technique === t} className={technique === t ? "is-active" : ""} onClick={() => { setTechnique(t); setArt({}); setMockups([]); }}>{detail.product.techniques.find((x) => x.key === t)?.name ?? t}</button>)}
          </div>
        )}
        <div className="pf-chips" role="radiogroup" aria-label="Print area">
          {areas.map((x) => <button key={x.placement} type="button" role="radio" disabled={uploading} aria-checked={placement === x.placement} className={placement === x.placement ? "is-active" : ""} onClick={() => setPlacement(x.placement)}>{x.name}{art[x.placement] ? " ✓" : ""}</button>)}
        </div>
        {area ? (
          <PrintfulArtwork key={`${technique}-${area.placement}`} area={area} art={art[area.placement]}
            others={placed.filter(([key]) => key !== area.placement).map(([key, item]) => ({ name: areas.find((x) => x.placement === key)?.name ?? key, art: item }))}
            getTarget={(type) => call<UploadTarget>({ action: "upload", type })}
            onChange={(next) => changeArt(area.placement, next)} onUploading={setUploading} />
        ) : <p className="muted">Printful has no print areas for this product here. Choose another product.</p>}
      </div>

      <div className="pf-section">
        <h3><span>3</span> Colours, sizes and prices</h3>
        {colors.length > 0 && (
          <div className="pf-swatches" aria-label="Colours">
            {colors.map(([color, code]) => {
              const on = pickedColors.includes(color);
              return <button key={color} type="button" aria-pressed={on} title={color} className={on ? "is-active" : ""} onClick={() => { setPickedColors((list) => on ? list.filter((x) => x !== color) : [...list, color]); setMockups([]); }}><i style={{ background: code ?? "#ccc" }} />{color}</button>;
            })}
          </div>
        )}
        {sizes.length > 1 && (
          <div className="pf-chips" aria-label="Sizes">
            {sizes.map((s) => { const on = pickedSizes.includes(s); return <button key={s} type="button" aria-pressed={on} className={on ? "is-active" : ""} onClick={() => setPickedSizes((list) => on ? list.filter((x) => x !== s) : [...list, s])}>{s}</button>; })}
          </div>
        )}
        <div className="pf-price-bar">
        <p className={`pf-hint${tooMany ? " pf-error" : ""}`}>{chosen.length} combination{chosen.length === 1 ? "" : "s"}{tooMany ? `: choose ${MAX_PRINTFUL_VARIANTS} or fewer.` : ""}</p>
          {sizeRows.length > 0 && (
            <div className="pf-ship-to">
              <span id="pf-ship-to">Shipping to</span>
              <Select items={COUNTRY_ITEMS} value={shipCountry} onValueChange={(next) => { if (next) setShipCountry(next as ShipCountry); }}>
                <SelectTrigger aria-labelledby="pf-ship-to" className="pf-select"><SelectValue /></SelectTrigger>
                <SelectContent container={listHost ?? undefined} alignItemWithTrigger={false} sideOffset={6} className="pf-select-list">{COUNTRY_ITEMS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
        </div>
        {sizeRows.length > 0 && (
          <div className="pf-prices-scroll"><table className="pf-prices">
            <thead><tr><th>Size</th><th><span className="pf-wide">Printful </span>cost</th><th><span className="pf-wide">Printful </span>shipping</th><th>Your price</th><th>Margin</th></tr></thead>
            <tbody>{sizeRows.map((r) => {
              const quote = shipping.quoteFor(r.variantId);
              const both = quote && shipping.terms ? marginBothWays(r.price, r.cost, quote.amount, shipping.terms) : { now: unitMargin(r.price, r.cost, null), other: null, otherPays: null };
              const m = both.now.margin === null ? null : Math.round(both.now.margin * 100);
              return (
                <tr key={r.size}>
                  <td>{r.size}</td><td>{money(r.cost, detail.currency)}</td>
                  <td className="pf-ship-cell">{quote ? <>{money(quote.amount)}{deliveryDays(quote) && <small>{deliveryDays(quote)}</small>}</>
                    : quote === null ? <small>Not available</small>
                    : shipping.problem ? "—" : <span className="pf-ship-loading" role="status" aria-label="Getting Printful's shipping price" />}</td>
                  <td><input type="number" min={0.5} step={0.01} value={(r.price / 100).toFixed(2)} aria-label={`Price for ${r.size}`} onChange={(e) => setPrices((p) => ({ ...p, [r.size]: Math.round(Number(e.target.value) * 100) }))} /></td>
                  <td className={m !== null && m < 20 ? "is-low" : ""}>{m === null ? "—" : `${m}%`}{both.other?.margin != null && <small>{Math.round(both.other.margin * 100)}% if {both.otherPays === "store" ? "you pay" : "they pay"} shipping</small>}</td>
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
        {shipping.problem && (
          <p className="pf-upload-error" role="alert"><TriangleAlert size={15} aria-hidden="true" /><span>{shipping.problem} <button type="button" className="pf-retry" onClick={shipping.retry}>Reload shipping prices</button></span></p>
        )}
        <p className="pf-hint">Printful&apos;s cost includes printing {placed.length > 1 ? `on ${placed.length} areas ` : ""}but not shipping. Margin is after estimated card fees, before ads.</p>
        {shown.length > 0 && shipping.paidBy && (
          <p className="pf-hint pf-ship-note">
            Shipping is Printful&apos;s live price for one item to {inCountry(shipCountry)}. {SHIPPING_NOTE[shipping.paidBy](inCountry(shipCountry))}
            {shown.some((quote) => quote.customs) && " Printful says customs fees may also apply."}
          </p>
        )}
      </div>

      <div className="pf-section">
        <h3><span>4</span> Mockups and details</h3>
        <button type="button" className="action-btn is-primary pf-make" disabled={mocking || uploading || !placed.length || !chosen.length} onClick={() => void makeMockups()}>
          {mocking ? <><LoaderCircle className="spin" size={15} /> Printful is making your mockups…</> : <><Sparkles size={15} /> {mockups.length ? "Make mockups again" : "Make mockups"}</>}
        </button>
        {!placed.length && <p className="pf-hint">Upload your artwork first.</p>}
        {pickedColors.length > MAX_MOCKUP_COLORS && <p className="pf-hint">Mockups are made for the first {MAX_MOCKUP_COLORS} colours; the others use the first photo.</p>}
        {mockups.length > 0 && <div className="pf-mockups">{mockups.map((m) => <img key={`${m.variantId}-${m.placement}-${m.url}`} src={m.url} alt={`${detail.variants.find((v) => v.id === m.variantId)?.color ?? ""} ${m.placement}`} />)}</div>}
        <div className="pf-fields">
          <label>Product name<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label>
          <label>Tagline (optional)<input value={tagline} maxLength={200} onChange={(e) => setTagline(e.target.value)} placeholder="Soft, heavyweight cotton with your design" /></label>
          {storefronts.length > 0 && (
            <div className="pf-field">
              <span id="pf-storefront">Add to storefront</span>
              <Select items={storefrontItems} value={storefront || "standalone"} onValueChange={(next) => { if (next) setStorefront(next === "standalone" ? "" : next); }}>
                <SelectTrigger aria-labelledby="pf-storefront" className="pf-select"><SelectValue /></SelectTrigger>
                <SelectContent container={listHost ?? undefined} alignItemWithTrigger={false} sideOffset={6} className="pf-select-list">{storefrontItems.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
        </div>
        <button type="button" className="action-btn is-primary pf-create" disabled={creating || !mockups.length || !name.trim() || !chosen.length || tooMany} onClick={() => void create()}>
          {creating ? <><LoaderCircle className="spin" size={15} /> Creating your product…</> : "Create product as a draft"}
        </button>
      </div>
    </section>
  );
}
