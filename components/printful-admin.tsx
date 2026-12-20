"use client";
/* eslint-disable @next/next/no-img-element -- Printful catalogue images, mockups and the artwork preview come from Printful's CDN and signed storage URLs, sized by CSS. */
/* eslint-disable @next/next/no-html-link-for-pages -- /api/admin/printful/connect is a route handler that redirects to Printful, so it needs a full page load. */
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowLeft, ArrowRight, CalendarCheck, Check, CreditCard, ExternalLink, ImagePlus, LoaderCircle, Palette, Plug, Printer, Radio, RefreshCw, Search, ShieldCheck, Shirt, Sparkles, Store, TriangleAlert, Truck, Unplug,
} from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { PrintfulOverview } from "@/lib/printful";
import {
  MAX_MOCKUP_COLORS, MAX_PRINTFUL_VARIANTS, marginPercent, positionFor, printDpi, suggestedPrice,
  type CatalogCategory, type CatalogProductDetail, type CatalogProductSummary, type Mockup, type PrintArea,
} from "@/lib/printful-shared";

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

function put(url: string, file: File, contentType: string) {
  return new Promise<void>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url);
    request.setRequestHeader("Content-Type", contentType);
    request.setRequestHeader("x-upsert", "false");
    request.onload = () => request.status >= 200 && request.status < 300 ? resolve() : reject(new Error("The upload failed. Please try again."));
    request.onerror = () => reject(new Error("The upload stopped. Check your connection and try again."));
    request.send(file);
  });
}

type Art = { url: string; width: number; height: number; scale: number; offset: number };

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
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const area: PrintArea | undefined = areas.find((a) => a.placement === placement) ?? areas[0];
  const placed = Object.entries(art).filter(([key]) => areas.some((a) => a.placement === key));
  const extra = placed.slice(1).reduce((sum, [key]) => sum + (detail.placementPrices[key] ?? 0), 0);
  const chosen = detail.variants.filter((v) => (!colors.length || (v.color && pickedColors.includes(v.color))) && (!sizes.length || (v.size && pickedSizes.includes(v.size))));
  const costOf = (id: number) => (detail.prices[id]?.[technique] ?? Object.values(detail.prices[id] ?? {})[0] ?? 0) + extra;
  const sizeKey = (v: { size: string | null }) => v.size ?? "One size";
  const sizeRows = [...new Map(chosen.map((v) => [sizeKey(v), v])).values()].map((v) => {
    const cost = Math.max(...chosen.filter((x) => sizeKey(x) === sizeKey(v)).map((x) => costOf(x.id)));
    return { size: sizeKey(v), cost, price: prices[sizeKey(v)] ?? suggestedPrice(cost) };
  });

  async function upload(file: File) {
    if (!area) return;
    if (!["image/png", "image/jpeg"].includes(file.type)) { toast.error("Print files must be PNG (best, with a transparent background) or JPG."); return; }
    if (file.size > 25 * 1024 * 1024) { toast.error("Print files can be up to 25 MB."); return; }
    setUploading(true);
    try {
      const size = await new Promise<{ width: number; height: number }>((resolve, reject) => {
        const img = new Image(); const url = URL.createObjectURL(file);
        img.onload = () => { resolve({ width: img.naturalWidth, height: img.naturalHeight }); URL.revokeObjectURL(url); };
        img.onerror = () => reject(new Error("That image couldn't be read."));
        img.src = url;
      });
      const target = await call<{ signedUrl: string; contentType: string; url: string }>({ action: "upload", type: file.type });
      await put(target.signedUrl, file, target.contentType);
      setArt((a) => ({ ...a, [area.placement]: { url: target.url, ...size, scale: 0.8, offset: 0.1 } }));
      setMockups([]);
    } catch (error) { toast.error((error as Error).message); }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ""; }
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

  const a = area ? art[area.placement] : undefined;
  const pos = area && a ? positionFor(area, a.scale, a.offset, a.height / a.width) : null;
  const dpi = a && pos ? printDpi(a.width, pos) : null;
  const tooMany = chosen.length > MAX_PRINTFUL_VARIANTS;

  return (
    <section className="workspace-panel pf-designer">
      <button type="button" className="pf-back" onClick={onBack}><ArrowLeft size={15} aria-hidden="true" /> All products</button>
      <div className="pf-designer-head">
        {detail.product.image && <img src={detail.product.image} alt="" />}
        <div><span className="eyebrow">{[detail.product.brand, detail.product.model].filter(Boolean).join(" · ")}</span><h2>{detail.product.name}</h2></div>
      </div>

      <div className="pf-section">
        <h3><span>2</span> Your artwork</h3>
        {techniques.length > 1 && (
          <div className="pf-chips" role="radiogroup" aria-label="Print technique">
            {techniques.map((t) => <button key={t} type="button" role="radio" aria-checked={technique === t} className={technique === t ? "is-active" : ""} onClick={() => { setTechnique(t); setArt({}); setMockups([]); }}>{detail.product.techniques.find((x) => x.key === t)?.name ?? t}</button>)}
          </div>
        )}
        <div className="pf-chips" role="radiogroup" aria-label="Print area">
          {areas.map((x) => <button key={x.placement} type="button" role="radio" aria-checked={placement === x.placement} className={placement === x.placement ? "is-active" : ""} onClick={() => setPlacement(x.placement)}>{x.name}{art[x.placement] ? " ✓" : ""}</button>)}
        </div>
        {area ? (
          <div className="pf-art">
            <div className="pf-canvas" style={{ aspectRatio: `${area.width} / ${area.height}` }}>
              {a && pos ? <img src={a.url} alt="Your artwork" style={{ left: `${(pos.left / area.width) * 100}%`, top: `${(pos.top / area.height) * 100}%`, width: `${(pos.width / area.width) * 100}%` }} /> : <span>{area.name} print area<br />{area.width}″ × {area.height}″</span>}
            </div>
            <div className="pf-art-controls">
              <input ref={fileRef} type="file" accept="image/png,image/jpeg" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
              <button type="button" className="action-btn is-primary" disabled={uploading} onClick={() => fileRef.current?.click()}>{uploading ? <LoaderCircle className="spin" size={15} /> : <ImagePlus size={15} />} {a ? "Replace artwork" : `Upload artwork for ${area.name.toLowerCase()}`}</button>
              <p className="pf-hint">PNG with a transparent background prints best. Aim for at least {Math.round(area.width * 150)} × {Math.round(area.height * 150)} pixels.</p>
              {a && (
                <>
                  <label className="pf-range">Size <input type="range" min={10} max={100} value={Math.round(a.scale * 100)} onChange={(e) => { setArt((x) => ({ ...x, [area.placement]: { ...a, scale: Number(e.target.value) / 100 } })); setMockups([]); }} /> <b>{Math.round(a.scale * 100)}%</b></label>
                  <label className="pf-range">Height <input type="range" min={0} max={100} value={Math.round(a.offset * 100)} onChange={(e) => { setArt((x) => ({ ...x, [area.placement]: { ...a, offset: Number(e.target.value) / 100 } })); setMockups([]); }} /> <b>{a.offset < 0.34 ? "Top" : a.offset < 0.67 ? "Middle" : "Bottom"}</b></label>
                  {dpi !== null && <p className={`pf-dpi${dpi < 150 ? " is-low" : ""}`}>{dpi < 150 ? <TriangleAlert size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />} {dpi} dpi at this size{dpi < 150 ? ": it may print blurry. Make it smaller or upload a larger file." : ""}</p>}
                  <button type="button" className="pf-link" onClick={() => { setArt((x) => { const n = { ...x }; delete n[area.placement]; return n; }); setMockups([]); }}>Remove from {area.name.toLowerCase()}</button>
                </>
              )}
            </div>
          </div>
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
        <p className={`pf-hint${tooMany ? " pf-error" : ""}`}>{chosen.length} combination{chosen.length === 1 ? "" : "s"}{tooMany ? `: choose ${MAX_PRINTFUL_VARIANTS} or fewer.` : ""}</p>
        {sizeRows.length > 0 && (
          <table className="pf-prices">
            <thead><tr><th>Size</th><th>Printful cost</th><th>Your price</th><th>Margin</th></tr></thead>
            <tbody>{sizeRows.map((r) => {
              const m = marginPercent(r.price, r.cost);
              return (
                <tr key={r.size}>
                  <td>{r.size}</td><td>{money(r.cost, detail.currency)}</td>
                  <td><input type="number" min={0.5} step={0.01} value={(r.price / 100).toFixed(2)} aria-label={`Price for ${r.size}`} onChange={(e) => setPrices((p) => ({ ...p, [r.size]: Math.round(Number(e.target.value) * 100) }))} /></td>
                  <td className={m !== null && m < 20 ? "is-low" : ""}>{m === null ? "—" : `${m}%`}</td>
                </tr>
              );
            })}</tbody>
          </table>
        )}
        <p className="pf-hint">Printful&apos;s cost includes printing {placed.length > 1 ? `on ${placed.length} areas ` : ""}but not shipping, which your customer pays at checkout.</p>
      </div>

      <div className="pf-section">
        <h3><span>4</span> Mockups and details</h3>
        <button type="button" className="action-btn is-primary" disabled={mocking || !placed.length || !chosen.length} onClick={() => void makeMockups()}>
          {mocking ? <><LoaderCircle className="spin" size={15} /> Printful is making your mockups…</> : <><Sparkles size={15} /> {mockups.length ? "Make mockups again" : "Make mockups"}</>}
        </button>
        {!placed.length && <p className="pf-hint">Upload your artwork first.</p>}
        {pickedColors.length > MAX_MOCKUP_COLORS && <p className="pf-hint">Mockups are made for the first {MAX_MOCKUP_COLORS} colours; the others use the first photo.</p>}
        {mockups.length > 0 && <div className="pf-mockups">{mockups.map((m) => <img key={`${m.variantId}-${m.placement}-${m.url}`} src={m.url} alt={`${detail.variants.find((v) => v.id === m.variantId)?.color ?? ""} ${m.placement}`} />)}</div>}
        <div className="pf-fields">
          <label>Product name<input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} /></label>
          <label>Tagline (optional)<input value={tagline} maxLength={200} onChange={(e) => setTagline(e.target.value)} placeholder="Soft, heavyweight cotton with your design" /></label>
          {storefronts.length > 0 && (
            <label>Add to storefront<select value={storefront} onChange={(e) => setStorefront(e.target.value)}><option value="">A standalone product</option>{storefronts.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          )}
        </div>
        <button type="button" className="action-btn is-primary pf-create" disabled={creating || !mockups.length || !name.trim() || !chosen.length || tooMany} onClick={() => void create()}>
          {creating ? <><LoaderCircle className="spin" size={15} /> Creating your product…</> : "Create product as a draft"}
        </button>
      </div>
    </section>
  );
}
