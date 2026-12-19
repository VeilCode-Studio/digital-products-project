"use client";
/* eslint-disable @next/next/no-img-element -- Pinterest images, Printful catalogue pictures and generated Pin designs come from many hosts; next/image would need each one allowlisted. */
/* eslint-disable @next/next/no-html-link-for-pages -- Connecting must be a full page load: the route redirects to Pinterest. */
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowRight, BadgeCheck, BookmarkPlus, CalendarClock, Check, ChevronDown, ChevronUp, Copy, ExternalLink, Eye, FileCheck2,
  Globe2, ImageIcon, LineChart, LoaderCircle, Pin, Plug, Plus, RefreshCw, Search, Send, ShieldAlert, ShoppingBag, Sparkles,
  Trash2, TriangleAlert, Unplug, Users, X, Database, PencilLine,
} from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { PinterestOverview } from "@/lib/pinterest";
import {
  AUDIENCE_LABELS, AUDIENCE_TYPES, CATEGORY_GENDERS, CATEGORY_REGIONS, CATEGORY_VERTICALS, ENGAGEMENT_TYPES, LOOKBACK_WINDOWS,
  PIN_ALT_MAX, PIN_DESCRIPTION_MAX, PIN_STATUS_LABELS, PIN_TITLE_MAX, REGION_LABELS, TREND_AGES, TREND_GENDERS, TREND_INTERESTS,
  TREND_REGIONS, TREND_TYPES, TREND_TYPE_LABELS, growthLabel, growthTitle, humanize, productFits, productTypesForCategory,
  protectedTerms, seasonalNote,
  type AudienceInsight, type CategoryDetail, type CategoryTrend, type Demographics, type FeaturedTopic, type KeywordTrend,
  type ProductType, type TrendResult,
} from "@/lib/pinterest-shared";

type Overview = PinterestOverview;
type Notice = { kind: "ok" | "error" | "declined"; message: string } | null;
type Tab = "overview" | "catalogue" | "pins" | "settings";

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const response = await fetch("/api/admin/pinterest", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error || json.message || "Something went wrong. Please try again.");
  return json as T;
}

const money = (minor: number | null | undefined, currency = "USD") =>
  minor === null || minor === undefined ? "—" : new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(minor / 100);
const count = (value: number | null | undefined) => (value === null || value === undefined ? "—" : new Intl.NumberFormat("en-US", { notation: value >= 10000 ? "compact" : "standard" }).format(value));
const when = (iso: string | null | undefined) => (iso ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : "—");
const day = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${iso}T00:00:00Z`));
const pct = (ratio: number | null | undefined) => (ratio === null || ratio === undefined ? "—" : `${Math.round(ratio * 1000) / 10}%`);
const ALL = "all";

/** A small dropdown on the shadcn Select, with "all" for no filter. */
function Pick({ label, value, onChange, options, allLabel }: { label: string; value: string; onChange: (value: string) => void; options: { value: string; label: string }[]; allLabel?: string }) {
  const items = allLabel ? [{ value: ALL, label: allLabel }, ...options] : options;
  return (
    <label className="pn-field">
      <span>{label}</span>
      <Select items={items} value={value} onValueChange={(next) => { if (next !== null) onChange(String(next)); }}>
        <SelectTrigger aria-label={label} className="pn-trigger"><SelectValue /></SelectTrigger>
        <SelectContent>{items.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
      </Select>
    </label>
  );
}

/** Weekly relative interest as a line; Pinterest's own prediction, when it gives one, dashed. */
function Sparkline({ series, predicted = [], label, height = 44 }: { series: { date: string; value: number }[]; predicted?: { date: string; value: number }[]; label: string; height?: number }) {
  const all = [...series, ...predicted];
  if (series.length < 2) return <span className="pn-muted">No curve</span>;
  const max = Math.max(1, ...all.map((p) => p.value));
  const w = 160, h = height;
  const x = (i: number) => (i / (all.length - 1)) * w;
  const y = (v: number) => h - 2 - (v / max) * (h - 4);
  const path = (points: { value: number }[], offset: number) => points.map((p, i) => `${i ? "L" : "M"}${x(i + offset).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const peak = series.reduce((best, p) => (p.value > best.value ? p : best), series[0]);
  return (
    <svg className="pn-spark" viewBox={`0 0 ${w} ${h}`} width={w} height={h} role="img" aria-label={`${label}: relative interest from ${day(series[0].date)} to ${day(series[series.length - 1].date)}, peak ${peak.value} in the week of ${day(peak.date)}.`}>
      <path d={path(series, 0)} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      {predicted.length > 0 && <path d={path([series[series.length - 1], ...predicted], series.length - 1)} fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 3" opacity="0.55" />}
    </svg>
  );
}

function Growth({ value, label }: { value: number | null; label: string }) {
  const cls = value === null ? "" : value > 0 ? "is-up" : value < 0 ? "is-down" : "";
  return <span className={`pn-growth ${cls}`} title={growthTitle(value)}><small>{label}</small>{growthLabel(value)}</span>;
}

function DemoBars({ demographics }: { demographics: Demographics | null }) {
  if (!demographics) return null;
  const rows = [...Object.entries(demographics.gender ?? {}), ...Object.entries(demographics.age ?? {})];
  if (!rows.length) return null;
  return (
    <dl className="pn-demo">
      {rows.map(([key, value]) => (
        <div key={key}><dt>{humanize(key)}</dt><dd><i style={{ width: `${Math.round(value * 100)}%` }} />{pct(value)}</dd></div>
      ))}
    </dl>
  );
}

function SourceLine({ result, extra }: { result: { retrievedAt: string; source: string; region: string }; extra?: string }) {
  return (
    <p className="pn-source">
      <Globe2 size={13} aria-hidden="true" /> {result.source} · {REGION_LABELS[result.region as keyof typeof REGION_LABELS] ?? result.region} · retrieved {when(result.retrievedAt)}.
      {" "}Values are relative interest (0–100 against the period&apos;s peak), not search volume, and not a promise of sales.{extra ? ` ${extra}` : ""}
    </p>
  );
}

// ---------- Main ----------

export type PinSeed = { keyword?: string; productId?: string };
export type PinterestTab = "overview" | "catalogue" | "pins" | "settings";
/** Lets the Research hub put a trend saved from Pinterest straight onto its board. */
const IdeaSavedContext = createContext<((idea: unknown) => void) | null>(null);

/** Pinterest Trends for the Research hub (/admin/research): the same four views, saving to the board there. */
export function PinterestResearch({ connected, printfulInstalled, onDraftPin, onIdeaSaved }: { connected: boolean; printfulInstalled: boolean; onDraftPin: (keyword: string) => void; onIdeaSaved: (idea: unknown) => void }) {
  return <IdeaSavedContext.Provider value={onIdeaSaved}><Research connected={connected} printfulInstalled={printfulInstalled} onDraftPin={onDraftPin} /></IdeaSavedContext.Provider>;
}

export function PinterestAdmin({ initial, notice, initialTab = "overview", initialSeed = null }: { initial: Overview; notice: Notice; initialTab?: PinterestTab; initialSeed?: PinSeed | null }) {
  const [data, setData] = useState(initial);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [pinSeed, setPinSeed] = useState<PinSeed | null>(initialSeed);
  const c = data.connection;
  const connected = c?.status === "connected";

  async function act(action: string, body: Record<string, unknown> = {}, key = action, success?: string) {
    setBusy(key);
    try {
      const next = await call<Overview & { run?: { published: number; deferred: number; failed: number } }>({ action, ...body });
      setData(next);
      if (next.run) toast.success(`Published ${next.run.published}${next.run.deferred ? `, ${next.run.deferred} waiting (daily limit or retry)` : ""}${next.run.failed ? `, ${next.run.failed} failed` : ""}.`);
      else if (success) toast.success(success);
      return true;
    } catch (error) {
      toast.error((error as Error).message);
      return false;
    } finally { setBusy(null); }
  }

  if (!data.configured) {
    return <section className="workspace-panel" role="status"><span className="eyebrow">COMING SOON</span><h2>Pinterest isn&apos;t switched on for PodStore yet.</h2><p>Check back shortly.</p></section>;
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: "overview", label: "Overview" }, { key: "catalogue", label: "Catalogue" }, { key: "pins", label: "Pins" }, { key: "settings", label: "Settings" },
  ];
  return (
    <div className="pn-stack">
      {notice && <p className={`pn-notice is-${notice.kind}`} role="status">{notice.kind === "ok" ? <Check size={15} /> : <TriangleAlert size={15} />} {notice.message}</p>}
      <section className={`pn-status ${connected ? "is-ok" : c ? "is-warn" : ""}`}>
        <span className="pn-status-icon"><Pin size={20} aria-hidden="true" /></span>
        <div className="pn-status-text">
          <strong>{connected ? `Connected to Pinterest as ${c.username ? `@${c.username}` : "your account"}` : c ? "Pinterest needs you to connect again" : "Connect your Pinterest account"}</strong>
          <span>{connected
            ? `${c.accountType === "BUSINESS" ? "Business account" : "Personal account"} · connected ${when(c.connectedAt)}`
            : c ? (c.lastError ?? "Pinterest stopped accepting the connection.")
              : "Product research and publishing Pins use your own Pinterest account. The catalogue feed, website claim and tag work without it."}</span>
        </div>
        <div className="pn-status-actions">
          {!connected && <a className="action-btn is-primary" href="/api/admin/pinterest/connect"><Plug size={15} /> {c ? "Connect again" : "Connect Pinterest"}</a>}
          {c && <button type="button" className="action-btn is-neutral pn-disconnect" disabled={!!busy} onClick={() => setConfirmDisconnect(true)}><Unplug size={15} /> Disconnect</button>}
        </div>
      </section>
      {connected && c.missingScopes.length > 0 && (
        <p className="pn-notice is-error" role="status"><TriangleAlert size={15} /> Your connection is missing {c.missingScopes.map((m) => m.scope).join(", ")} ({c.missingScopes.map((m) => m.use).join("; ")}). Connect again and approve every permission.</p>
      )}

      <nav className="pn-tabs" aria-label="Pinterest sections">
        {tabs.map((t) => <button key={t.key} type="button" aria-current={tab === t.key ? "page" : undefined} className={tab === t.key ? "is-active" : ""} onClick={() => setTab(t.key)}>{t.label}</button>)}
        <Link href="/admin/research?source=pinterest" className="pn-tab-link">Trends research <ArrowRight size={14} /></Link>
      </nav>

      {tab === "overview" && <OverviewTab data={data} goTo={setTab} />}
      {tab === "catalogue" && <CatalogueTab data={data} connected={connected} />}
      {tab === "pins" && <PinsTab data={data} connected={connected} busy={busy} act={act} seed={pinSeed} clearSeed={() => setPinSeed(null)} />}
      {tab === "settings" && <SettingsTab data={data} busy={busy} act={act} />}

      <AlertDialog open={confirmDisconnect} onOpenChange={setConfirmDisconnect}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disconnect Pinterest?</AlertDialogTitle>
            <AlertDialogDescription>Product research and publishing stop until you connect again. Approved Pins that haven&apos;t gone out yet return to drafts. Your feed, website claim, tag and drafts stay.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep connected</AlertDialogCancel>
            <AlertDialogAction className="action-btn is-danger" onClick={() => void act("disconnect", {}, "disconnect", "Pinterest disconnected.")}>Disconnect</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ---------- Overview ----------

function OverviewTab({ data, goTo }: { data: Overview; goTo: (tab: Tab) => void }) {
  const connected = data.connection?.status === "connected";
  const scheduled = data.pins.filter((p) => p.status === "scheduled").length;
  const published = data.pins.filter((p) => p.status === "published").length;
  const failed = data.pins.filter((p) => p.status === "failed").length;
  const acc = data.account?.ok ? data.account.value : null;
  const websites = data.websites?.ok ? data.websites.value : [];
  return (
    <div className="pn-stack">
      {data.accessTier === "trial" && (
        <TrialCallout />
      )}
      <section className="workspace-panel">
        <div className="pn-head"><span className="pn-step">Set up</span><h2>Your storefronts on Pinterest</h2></div>
        {data.storefronts.length === 0 ? <p className="pn-muted">Create a storefront first. <Link href="/admin/site">Storefronts</Link></p> : (
          <ul className="pn-checklist">
            {data.storefronts.map((s) => {
              const host = (() => { try { return new URL(s.url).host + new URL(s.url).pathname.replace(/\/$/, ""); } catch { return s.url; } })();
              const claim = websites.find((w) => host.startsWith(w.website.replace(/^https?:\/\//, "").replace(/\/$/, "")));
              const steps = [
                { done: s.published, label: "Published storefront", hint: "Pinterest only lists published products." },
                { done: s.published, label: "Catalogue feed ready", hint: "Add its address in Pinterest: Catalogue tab." },
                { done: !!s.verifyCode, label: claim?.status === "verified" ? "Website claimed and verified" : s.verifyCode ? "Claim code added" : "Claim your website", hint: s.verifyCode && claim?.status !== "verified" ? "Press Verify in Pinterest's Claim website screen." : "Settings tab" },
                { done: !!s.tagId, label: "Pinterest tag", hint: "Settings tab" },
                { done: !!(s.tagId && s.adAccountId && s.hasConversionToken), label: "Server-side purchases", hint: "Settings tab" },
              ];
              return (
                <li key={s.id}>
                  <div className="pn-check-head"><strong>{s.name}</strong><a href={s.url} target="_blank" rel="noreferrer">{host} <ExternalLink size={12} /></a></div>
                  <ol>{steps.map((step) => <li key={step.label} className={step.done ? "is-done" : ""}>{step.done ? <Check size={14} /> : <span className="pn-dot" />}<span>{step.label}{!step.done && <small> · {step.hint}</small>}</span></li>)}</ol>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="pn-grid-2">
        <section className="workspace-panel">
          <div className="pn-head"><span className="pn-step">Reported by Pinterest</span><h2>Your account, last 30 days</h2></div>
          {!connected ? <p className="pn-muted">Connect Pinterest to see impressions, saves and clicks.</p>
            : data.account && !data.account.ok ? <p className="pn-muted">{data.account.message}</p>
              : acc && (
                <dl className="pn-metrics">
                  <div><dt>Impressions</dt><dd>{count(acc.impressions)}</dd></div>
                  <div><dt>Saves</dt><dd>{count(acc.saves)}</dd></div>
                  <div><dt>Pin clicks</dt><dd>{count(acc.pinClicks)}</dd></div>
                  <div><dt>Outbound clicks</dt><dd>{count(acc.outboundClicks)}</dd></div>
                </dl>
              )}
          <p className="pn-fine">Pinterest&apos;s own figures for your whole account ({acc ? `${day(acc.from)}–${day(acc.to)}` : "last 30 days"}), read live and not stored.</p>
        </section>
        <section className="workspace-panel">
          <div className="pn-head"><span className="pn-step">Seen by PodStore</span><h2>Purchases, last 30 days</h2></div>
          <dl className="pn-metrics">
            <div><dt>Purchases sent to Pinterest</dt><dd>{data.commerce.eventsSent}</dd></div>
            <div><dt>Their value</dt><dd>{money(data.commerce.revenueSent, data.commerce.currency)}</dd></div>
            <div><dt>Orders with a Pinterest click</dt><dd>{data.commerce.clickOrders}</dd></div>
            <div><dt>Their value</dt><dd>{money(data.commerce.clickRevenue, data.commerce.currency)}</dd></div>
          </dl>
          <p className="pn-fine">Paid storefront orders. &ldquo;With a Pinterest click&rdquo; means the shopper&apos;s browser carried a Pinterest click ID when they checked out; it&apos;s our only attribution rule. Pinterest&apos;s attributed conversions are in Ads Manager. Test events are left out.</p>
        </section>
      </div>

      <section className="workspace-panel pn-pins-summary">
        <div className="pn-head"><span className="pn-step">Pins</span><h2>{published} published · {scheduled} scheduled{failed ? ` · ${failed} need attention` : ""}</h2></div>
        <div className="pn-row-actions">
          <Link className="action-btn is-primary" href="/admin/research?source=pinterest"><Sparkles size={15} /> Find a trend</Link>
          <button type="button" className="action-btn is-neutral" onClick={() => goTo("pins")}><Pin size={15} /> Make a Pin</button>
        </div>
      </section>
    </div>
  );
}

// ---------- Research ----------

type Mode = "keywords" | "categories" | "topics" | "audience";
type Owned = Record<string, number>;

function Research({ connected, printfulInstalled, onDraftPin }: { connected: boolean; printfulInstalled: boolean; onDraftPin: (keyword: string) => void }) {
  const [mode, setMode] = useState<Mode>("keywords");
  if (!connected) {
    return (
      <section className="workspace-panel pn-empty">
        <LineChart size={28} aria-hidden="true" />
        <h2>Connect Pinterest to research trends</h2>
        <p>Research reads Pinterest Trends with your own account each time you look, so the figures are current and stay yours.</p>
        <a className="action-btn is-primary" href="/api/admin/pinterest/connect"><Plug size={15} /> Connect Pinterest</a>
      </section>
    );
  }
  const modes: { key: Mode; label: string; Icon: typeof Search }[] = [
    { key: "keywords", label: "Searches", Icon: Search }, { key: "categories", label: "Product categories", Icon: ShoppingBag },
    { key: "topics", label: "Featured topics", Icon: Sparkles }, { key: "audience", label: "Audience", Icon: Users },
  ];
  return (
    <div className="pn-stack">
      <div className="pn-segment" role="tablist" aria-label="Research views">
        {modes.map(({ key, label, Icon }) => <button key={key} type="button" role="tab" aria-selected={mode === key} className={mode === key ? "is-active" : ""} onClick={() => setMode(key)}><Icon size={14} /> {label}</button>)}
      </div>
      <p className="pn-ip"><ShieldAlert size={15} aria-hidden="true" /> Trends show what people search for, not what you may print. Never use someone else&apos;s characters, logos, brand names or artwork; make your own original design.</p>
      <div hidden={mode !== "keywords"}><KeywordResearch printfulInstalled={printfulInstalled} onDraftPin={onDraftPin} /></div>
      <div hidden={mode !== "categories"}><CategoryResearch printfulInstalled={printfulInstalled} /></div>
      <div hidden={mode !== "topics"}><TopicResearch /></div>
      <div hidden={mode !== "audience"}><AudienceResearch /></div>
    </div>
  );
}

function KeywordResearch({ printfulInstalled, onDraftPin, presetKeywords }: { printfulInstalled: boolean; onDraftPin: (keyword: string) => void; presetKeywords?: string }) {
  const [region, setRegion] = useState("US");
  const [type, setType] = useState<string>("growing");
  const [interest, setInterest] = useState(ALL);
  const [gender, setGender] = useState(ALL);
  const [age, setAge] = useState(ALL);
  const [keywords, setKeywords] = useState(presetKeywords ?? "");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<(TrendResult<KeywordTrend> & { owned: Owned; interest: string | null }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  async function load() {
    setLoading(true); setError(null);
    try {
      const r = await call<TrendResult<KeywordTrend> & { owned: Owned }>({
        action: "keywords", region, type, limit: 25,
        interests: interest === ALL ? [] : [interest], genders: gender === ALL ? [] : [gender], ages: age === ALL ? [] : [age],
        keywords: keywords.split(",").map((k) => k.trim()).filter(Boolean),
      });
      setResult({ ...r, interest: interest === ALL ? null : interest });
      setOpen(null);
    } catch (e) { setError((e as Error).message); }
    finally { setLoading(false); }
  }

  return (
    <section className="workspace-panel">
      <div className="pn-head"><span className="pn-step">Pinterest Trends</span><h2>What people are searching for</h2><p className="pn-muted">Pick a market and a view, then narrow it down. Every search reads Pinterest live.</p></div>
      <div className="pn-filters">
        <Pick label="Market" value={region} onChange={setRegion} options={TREND_REGIONS.map((r) => ({ value: r, label: REGION_LABELS[r] }))} />
        <Pick label="View" value={type} onChange={setType} options={TREND_TYPES.map((t) => ({ value: t, label: TREND_TYPE_LABELS[t].label }))} />
        <Pick label="Interest" value={interest} onChange={setInterest} allLabel="All interests" options={TREND_INTERESTS.map((i) => ({ value: i, label: humanize(i) }))} />
        <Pick label="Gender" value={gender} onChange={setGender} allLabel="Everyone" options={TREND_GENDERS.map((g) => ({ value: g, label: humanize(g) }))} />
        <Pick label="Age" value={age} onChange={setAge} allLabel="All ages" options={TREND_AGES.map((a) => ({ value: a, label: a }))} />
        <label className="pn-field pn-grow"><span>Must contain (optional, commas)</span>
          <input className="pn-input" value={keywords} maxLength={200} placeholder="mug, wall art, dog mom" onChange={(e) => setKeywords(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void load(); }} />
        </label>
        <button type="button" className="action-btn is-primary pn-go" disabled={loading} onClick={() => void load()}>{loading ? <LoaderCircle size={15} className="spin" /> : <Search size={15} />} Show trends</button>
      </div>
      <p className="pn-fine">{TREND_TYPE_LABELS[type as keyof typeof TREND_TYPE_LABELS]?.hint}.</p>
      {error && <p className="pn-notice is-error" role="alert"><TriangleAlert size={15} /> {error}</p>}
      {result && (
        result.items.length === 0 ? <p className="pn-muted pn-pad">Pinterest has no trends for these filters. Try a wider market or fewer filters.</p> : (
          <>
            <SourceLine result={result} extra="“New” means it rose from almost no searches." />
            <ul className="pn-trends">
              {result.items.map((t, i) => (
                <li key={t.keyword} className={open === t.keyword ? "is-open" : ""}>
                  <button type="button" className="pn-trend-row" aria-expanded={open === t.keyword} onClick={() => setOpen(open === t.keyword ? null : t.keyword)}>
                    <span className="pn-rank">{i + 1}</span>
                    <span className="pn-kw"><strong>{t.keyword}</strong>{result.owned[t.keyword] ? <small>{result.owned[t.keyword]} of your products mention this</small> : null}</span>
                    <Growth value={t.wow} label="Week" /><Growth value={t.mom} label="Month" /><Growth value={t.yoy} label="Year" />
                    <Sparkline series={t.series} predicted={t.predicted} label={t.keyword} />
                    {open === t.keyword ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </button>
                  {open === t.keyword && <Opportunity trend={t} region={result.region} interest={result.interest} printfulInstalled={printfulInstalled} onDraftPin={onDraftPin} />}
                </li>
              ))}
            </ul>
          </>
        )
      )}
    </section>
  );
}

/** Why a trend might be worth a product: each signal stated plainly, with no made-up score. */
function Opportunity({ trend, region, interest, printfulInstalled, onDraftPin }: { trend: KeywordTrend; region: string; interest: string | null; printfulInstalled: boolean; onDraftPin: (keyword: string) => void }) {
  const fits = useMemo(() => productFits(trend.keyword, interest), [trend.keyword, interest]);
  const blocked = protectedTerms(trend.keyword);
  const season = seasonalNote(trend.series);
  const [saving, setSaving] = useState(false);
  const onIdeaSaved = useContext(IdeaSavedContext);
  const momentum = [
    trend.wow !== null ? `week on week ${growthLabel(trend.wow)}` : null,
    trend.mom !== null ? `month on month ${growthLabel(trend.mom)}` : null,
    trend.yoy !== null ? `year on year ${growthLabel(trend.yoy)}` : null,
  ].filter(Boolean).join(", ");
  async function save() {
    setSaving(true);
    try { const r = await call<{ idea: unknown }>({ action: "saveIdea", keyword: trend.keyword, region, kind: "search trend" }); onIdeaSaved?.(r.idea); toast.success("Saved to your research board."); }
    catch (e) { toast.error((e as Error).message); } finally { setSaving(false); }
  }
  return (
    <div className="pn-opportunity">
      {blocked.length > 0 && <p className="pn-notice is-error" role="alert"><ShieldAlert size={15} /> &ldquo;{blocked.join("”, “")}&rdquo; is likely someone&apos;s trademark or character. Don&apos;t make products with it unless you hold a licence.</p>}
      <div className="pn-signals">
        <div><h3>Momentum</h3><p>{momentum ? `Pinterest reports ${momentum} in ${REGION_LABELS[region as keyof typeof REGION_LABELS] ?? region}.` : "Pinterest gave no growth figures."}</p></div>
        <div><h3>Timing</h3><p>{season
          ? season.direction === "higher" ? `Last year the next eight weeks ran higher than now (average ${season.ahead} against ${season.recent}). Interest peaked the week of ${day(season.peak)}: a sign to list early.`
            : season.direction === "lower" ? `Last year interest fell over the next eight weeks (average ${season.ahead} against ${season.recent} now); the peak was the week of ${day(season.peak)}.`
              : `Last year the coming weeks looked about the same as now. Peak: week of ${day(season.peak)}.`
          : "Not enough history to compare with last year."} This compares last year&apos;s curve; it&apos;s not a forecast.</p></div>
        <div><h3>Who searches</h3>{trend.demographics ? <DemoBars demographics={trend.demographics} /> : <p>Pinterest gave no breakdown.</p>}</div>
      </div>
      <h3 className="pn-sub">Products you could make</h3>
      <ul className="pn-fits">
        {fits.map(({ type, reason }) => <FitRow key={type.key} type={type} reason={reason} printfulInstalled={printfulInstalled} />)}
      </ul>
      <div className="pn-row-actions">
        <button type="button" className="action-btn is-neutral" disabled={saving} onClick={() => void save()}>{saving ? <LoaderCircle size={15} className="spin" /> : <BookmarkPlus size={15} />} Save to research board</button>
        <button type="button" className="action-btn is-neutral" onClick={() => onDraftPin(trend.keyword)}><Pin size={15} /> Use in a Pin</button>
        <a className="action-btn is-neutral" href={`https://www.pinterest.com/search/pins/?q=${encodeURIComponent(trend.keyword)}`} target="_blank" rel="noreferrer"><Eye size={15} /> See it on Pinterest</a>
      </div>
    </div>
  );
}

type Suppliers = {
  type: { key: string; label: string };
  printful: { status: "ok"; category: { id: number; title: string }; total: number; products: { id: number; name: string; brand: string | null; image: string | null }[] } | { status: "not_installed" | "no_match" } | { status: "error"; message: string };
  cj: { status: "ok"; products: { id: string; name: string; image: string | null; cost: number | null; url: string; stock: number | null; deliveryDays: number | null }[] } | { status: "unavailable" } | { status: "error"; message: string };
};

function FitRow({ type, reason, printfulInstalled }: { type: ProductType; reason: string; printfulInstalled: boolean }) {
  const [state, setState] = useState<Suppliers | null>(null);
  const [loading, setLoading] = useState(false);
  async function load() {
    setLoading(true);
    try { setState(await call<Suppliers>({ action: "suppliers", type: type.key })); }
    catch (e) { toast.error((e as Error).message); } finally { setLoading(false); }
  }
  return (
    <li>
      <div className="pn-fit-head">
        <span><strong>{type.label}</strong><small>{reason}</small></span>
        {!state && <button type="button" className="action-btn is-neutral" disabled={loading} onClick={() => void load()}>{loading ? <LoaderCircle size={15} className="spin" /> : <Search size={15} />} Find supplier products</button>}
      </div>
      {state && (
        <div className="pn-suppliers">
          <div>
            <h4>Printful</h4>
            {state.printful.status === "ok" ? (
              <>
                <ul className="pn-mini-grid">
                  {state.printful.products.map((p) => (
                    <li key={p.id}><Link href={`/admin/printful?category=${state.printful.status === "ok" ? state.printful.category.id : ""}&product=${p.id}`}>
                      {p.image ? <img src={p.image} alt="" loading="lazy" /> : <span className="pn-noimg"><ImageIcon size={18} /></span>}<span>{p.name}</span>
                    </Link></li>
                  ))}
                </ul>
                <Link className="pn-link" href={`/admin/printful?category=${state.printful.category.id}`}>All {state.printful.total} in {state.printful.category.title} <ArrowRight size={13} /></Link>
                <p className="pn-fine">Printful shows its cost and your margin once you pick a product and colours.</p>
              </>
            ) : state.printful.status === "not_installed" ? <p className="pn-muted">{printfulInstalled ? "Connect Printful to see its products." : <>Install the <Link href="/admin/apps">Printful app</Link> to make this with your own design.</>}</p>
              : state.printful.status === "no_match" ? <p className="pn-muted">Printful has no catalogue category for this.</p>
                : state.printful.status === "error" ? <p className="pn-muted">{state.printful.message}</p> : null}
          </div>
          <div>
            <h4>CJdropshipping</h4>
            {state.cj.status === "ok" ? (
              state.cj.products.length ? (
                <ul className="pn-mini-grid">
                  {state.cj.products.map((p) => (
                    <li key={p.id}><a href={p.url} target="_blank" rel="noreferrer">
                      {p.image ? <img src={p.image} alt="" loading="lazy" /> : <span className="pn-noimg"><ImageIcon size={18} /></span>}
                      <span>{p.name}</span><small>{p.cost !== null ? `Cost ${money(p.cost)}` : "Cost not given"}{p.deliveryDays ? ` · ${p.deliveryDays} days` : ""}</small>
                    </a></li>
                  ))}
                </ul>
              ) : <p className="pn-muted">CJ found nothing for &ldquo;{type.cj}&rdquo;.</p>
            ) : state.cj.status === "unavailable" ? <p className="pn-muted">CJ supplier search isn&apos;t available for this workspace.</p> : <p className="pn-muted">{state.cj.message}</p>}
          </div>
        </div>
      )}
    </li>
  );
}

function CategoryResearch({ printfulInstalled }: { printfulInstalled: boolean }) {
  const [region, setRegion] = useState("US");
  const [vertical, setVertical] = useState(ALL);
  const [gender, setGender] = useState(ALL);
  const [age, setAge] = useState(ALL);
  const [engagement, setEngagement] = useState("ENGAGEMENT");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<TrendResult<CategoryTrend> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ result: TrendResult<CategoryDetail>; lookback: number } | null>(null);
  const [opening, setOpening] = useState<string | null>(null);

  async function load() {
    setLoading(true); setError(null); setDetail(null);
    try {
      setResult(await call<TrendResult<CategoryTrend>>({ action: "categories", region, verticals: vertical === ALL ? [] : [vertical], genders: gender === ALL ? [] : [gender], ages: age === ALL ? [] : [age], engagement }));
    } catch (e) { setError((e as Error).message); } finally { setLoading(false); }
  }
  async function openCategory(category: string, lookback = 365) {
    setOpening(category);
    try { setDetail({ result: await call<TrendResult<CategoryDetail>>({ action: "category", category, region, lookback, engagement }), lookback }); }
    catch (e) { toast.error((e as Error).message); } finally { setOpening(null); }
  }
  const d = detail?.result.items[0];
  return (
    <section className="workspace-panel">
      <div className="pn-head"><span className="pn-step">Shopping categories</span><h2>Product categories gaining interest</h2><p className="pn-muted">Pinterest&apos;s shopping categories with the fastest-rising engagement. Available for the US, UK and Ireland, and Canada.</p></div>
      <div className="pn-filters">
        <Pick label="Market" value={region} onChange={setRegion} options={CATEGORY_REGIONS.map((r) => ({ value: r, label: REGION_LABELS[r] }))} />
        <Pick label="Area" value={vertical} onChange={setVertical} allLabel="All areas" options={CATEGORY_VERTICALS.map((v) => ({ value: v, label: humanize(v) }))} />
        <Pick label="Gender" value={gender} onChange={setGender} allLabel="Everyone" options={CATEGORY_GENDERS.map((g) => ({ value: g, label: humanize(g) }))} />
        <Pick label="Age" value={age} onChange={setAge} allLabel="All ages" options={TREND_AGES.map((a) => ({ value: a, label: a }))} />
        <Pick label="Measured by" value={engagement} onChange={setEngagement} options={ENGAGEMENT_TYPES.map((e) => ({ value: e, label: e === "OUTBOUND_CLICK" ? "Clicks to websites" : humanize(e) }))} />
        <button type="button" className="action-btn is-primary pn-go" disabled={loading} onClick={() => void load()}>{loading ? <LoaderCircle size={15} className="spin" /> : <Search size={15} />} Show categories</button>
      </div>
      {error && <p className="pn-notice is-error" role="alert"><TriangleAlert size={15} /> {error}</p>}
      {result && (result.items.length === 0 ? <p className="pn-muted pn-pad">No categories for these filters.</p> : (
        <>
          <SourceLine result={result} extra="Relative volume compares categories with the top one (100)." />
          <ul className="pn-cats">
            {result.items.map((cat) => {
              const types = productTypesForCategory(cat.category);
              return (
                <li key={cat.category} className={d?.category === cat.category ? "is-open" : ""}>
                  <button type="button" onClick={() => void openCategory(cat.category)} aria-expanded={d?.category === cat.category}>
                    <span className="pn-kw"><strong>{cat.label}</strong>{types.length > 0 && <small className="pn-pod">Print on demand: {types.map((t) => t.label).join(", ")}</small>}</span>
                    <span className="pn-bar" aria-label={`Relative volume ${cat.relativeVolume ?? "not given"}`}><i style={{ width: `${cat.relativeVolume ?? 0}%` }} /></span>
                    <Growth value={cat.mom} label="Month" />
                    {opening === cat.category ? <LoaderCircle size={15} className="spin" /> : <ChevronDown size={16} />}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ))}
      {d && detail && (
        <div className="pn-detail">
          <div className="pn-detail-head">
            <h3>{d.label}</h3>
            <Pick label="Period" value={String(detail.lookback)} onChange={(v) => void openCategory(d.category, Number(v))} options={LOOKBACK_WINDOWS.map((w) => ({ value: String(w), label: w === 730 ? "2 years" : w === 365 ? "1 year" : `${w} days` }))} />
            <button type="button" className="action-btn is-neutral" aria-label="Close" onClick={() => setDetail(null)}><X size={15} /></button>
          </div>
          <Sparkline series={d.series} predicted={d.predicted} label={d.label} height={70} />
          <div className="pn-signals">
            <div><h3>Searched with it</h3>{d.relatedSearches.length ? <p className="pn-chips">{d.relatedSearches.map((s) => <span key={s}>{s}</span>)}</p> : <p>None given.</p>}</div>
            <div><h3>Who engages</h3>{d.demographics ? <DemoBars demographics={d.demographics} /> : <p>No breakdown.</p>}</div>
          </div>
          {productTypesForCategory(d.category).length > 0 && (
            <>
              <h3 className="pn-sub">Make it yourself</h3>
              <ul className="pn-fits">{productTypesForCategory(d.category).map((t) => <FitRow key={t.key} type={t} reason={`Pinterest's "${d.label}" category is this kind of product.`} printfulInstalled={printfulInstalled} />)}</ul>
            </>
          )}
          <SourceLine result={detail.result} />
        </div>
      )}
    </section>
  );
}

function TopicResearch() {
  const [region, setRegion] = useState("US");
  const [interest, setInterest] = useState("ALL");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<TrendResult<FeaturedTopic> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const interests = ["ALL", "ANIMALS", "ARCHITECTURE", "ART", "BEAUTY", "DIY_AND_CRAFTS", "EDUCATION", "EVENT_PLANNING", "FASHION", "FOOD_AND_DRINKS", "GARDENING", "HEALTH", "HOME_DECOR", "PARENTING", "TRAVEL", "WEDDING"];
  async function load() {
    setLoading(true); setError(null);
    try { setResult(await call<TrendResult<FeaturedTopic>>({ action: "topics", region, interest })); }
    catch (e) { setError((e as Error).message); } finally { setLoading(false); }
  }
  return (
    <section className="workspace-panel">
      <div className="pn-head"><span className="pn-step">Editors&apos; picks</span><h2>Featured topics</h2><p className="pn-muted">Themes Pinterest is highlighting now, with example Pins. Good for design ideas; check what&apos;s already out there.</p></div>
      <div className="pn-filters">
        <Pick label="Market" value={region} onChange={setRegion} options={CATEGORY_REGIONS.map((r) => ({ value: r, label: REGION_LABELS[r] }))} />
        <Pick label="Interest" value={interest} onChange={setInterest} options={interests.map((i) => ({ value: i, label: i === "ALL" ? "All interests" : humanize(i) }))} />
        <button type="button" className="action-btn is-primary pn-go" disabled={loading} onClick={() => void load()}>{loading ? <LoaderCircle size={15} className="spin" /> : <Search size={15} />} Show topics</button>
      </div>
      {error && <p className="pn-notice is-error" role="alert"><TriangleAlert size={15} /> {error}</p>}
      {result && (result.items.length === 0 ? <p className="pn-muted pn-pad">No featured topics right now.</p> : (
        <>
          <SourceLine result={result} />
          <ul className="pn-topics">
            {result.items.map((t) => (
              <li key={t.id}>
                <div className="pn-topic-pics">{t.images.map((src) => <img key={src} src={src} alt="" loading="lazy" />)}</div>
                <strong>{t.title}</strong><p>{t.description}</p>
              </li>
            ))}
          </ul>
        </>
      ))}
    </section>
  );
}

function AudienceResearch() {
  const [accounts, setAccounts] = useState<{ id: string; name: string; country: string | null }[] | null>(null);
  const [account, setAccount] = useState("");
  const [type, setType] = useState<string>("YOUR_TOTAL_AUDIENCE");
  const [loading, setLoading] = useState<string | null>(null);
  const [insight, setInsight] = useState<AudienceInsight | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function loadAccounts() {
    setLoading("accounts"); setError(null);
    try { const r = await call<{ accounts: { id: string; name: string; country: string | null }[] }>({ action: "adAccounts" }); setAccounts(r.accounts); if (r.accounts[0]) setAccount(r.accounts[0].id); }
    catch (e) { setError((e as Error).message); } finally { setLoading(null); }
  }
  async function load() {
    setLoading("insight"); setError(null);
    try { setInsight(await call<AudienceInsight>({ action: "audience", adAccountId: account, type })); }
    catch (e) { setError((e as Error).message); } finally { setLoading(null); }
  }
  return (
    <section className="workspace-panel">
      <div className="pn-head"><span className="pn-step">Audience insights</span><h2>Who your audience is, and what interests them</h2><p className="pn-muted">Aggregated by Pinterest for your ad account; never individual people. Needs a Pinterest ad account.</p></div>
      {accounts === null ? (
        <button type="button" className="action-btn is-primary" disabled={loading === "accounts"} onClick={() => void loadAccounts()}>{loading === "accounts" ? <LoaderCircle size={15} className="spin" /> : <Users size={15} />} Load my ad accounts</button>
      ) : accounts.length === 0 ? (
        <p className="pn-muted">Your Pinterest account has no ad account yet. Create one in <a href="https://ads.pinterest.com/" target="_blank" rel="noreferrer">Pinterest Ads Manager</a> (no spend needed), then come back.</p>
      ) : (
        <div className="pn-filters">
          <Pick label="Ad account" value={account} onChange={setAccount} options={accounts.map((a) => ({ value: a.id, label: `${a.name}${a.country ? ` (${a.country})` : ""}` }))} />
          <Pick label="Audience" value={type} onChange={setType} options={AUDIENCE_TYPES.map((t) => ({ value: t, label: AUDIENCE_LABELS[t] }))} />
          <button type="button" className="action-btn is-primary pn-go" disabled={!account || loading === "insight"} onClick={() => void load()}>{loading === "insight" ? <LoaderCircle size={15} className="spin" /> : <Search size={15} />} Show insights</button>
        </div>
      )}
      {error && <p className="pn-notice is-error" role="alert"><TriangleAlert size={15} /> {error}</p>}
      {insight && (
        <div className="pn-audience">
          <p className="pn-source"><Users size={13} /> {AUDIENCE_LABELS[insight.type as keyof typeof AUDIENCE_LABELS] ?? insight.type}{insight.size !== null ? ` · about ${count(insight.size)}${insight.sizeIsUpperBound ? " or fewer" : ""} people` : ""}{insight.date ? ` · as of ${day(insight.date)}` : ""} · Pinterest Audience Insights, read live.</p>
          {insight.categories.length === 0 ? <p className="pn-muted">Pinterest has no interest data for this audience yet (it needs enough activity).</p> : (
            <table className="pn-table">
              <thead><tr><th>Interest</th><th>Share of audience</th><th title="100 = the same as everyone on Pinterest; higher means more interested than average">Affinity</th></tr></thead>
              <tbody>{insight.categories.map((cat) => (
                <tr key={cat.key || cat.name}><td>{cat.name}{cat.subcategories.length > 0 && <small>{cat.subcategories.slice(0, 4).map((s) => s.name).join(", ")}</small>}</td><td>{pct(cat.ratio)}</td><td>{cat.index === null ? "—" : Math.round(cat.index * 100) / 100}</td></tr>
              ))}</tbody>
            </table>
          )}
          <div className="pn-demo-grid">
            {(["genders", "ages", "devices", "countries", "metros"] as const).map((k) => insight.demographics[k].length > 0 && (
              <div key={k}><h3>{humanize(k)}</h3><dl className="pn-demo">{insight.demographics[k].slice(0, 8).map((v) => <div key={v.key || v.name}><dt>{v.name}</dt><dd><i style={{ width: `${Math.round((v.ratio ?? 0) * 100)}%` }} />{pct(v.ratio)}</dd></div>)}</dl></div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

// ---------- Catalogue ----------

type FeedCheck = { available: false; reason: string } | { available: true; items: number; products: number; currency: string | null; link: string; problems: { level: "error" | "warning"; text: string; count: number }[]; sample: { id: string; title: string; price: number; currency: string; image: string | null; link: string }[] };

function CatalogueTab({ data, connected }: { data: Overview; connected: boolean }) {
  const [checks, setChecks] = useState<Record<string, FeedCheck>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [feeds, setFeeds] = useState<{ id: string; name: string; location: string; status: string; format: string }[] | null>(null);
  const [feedError, setFeedError] = useState<string | null>(null);
  async function check(id: string, kind: "storefront" | "store" = "storefront") {
    setBusy(id);
    try { const r = await call<FeedCheck>({ action: "feedCheck", ...(kind === "store" ? { productId: id } : { storefrontId: id }) }); setChecks((c) => ({ ...c, [id]: r })); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  }
  async function loadFeeds() {
    setBusy("feeds"); setFeedError(null);
    try { setFeeds((await call<{ feeds: typeof feeds & object }>({ action: "catalogFeeds" })).feeds); }
    catch (e) { setFeedError((e as Error).message); } finally { setBusy(null); }
  }
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => toast.success("Copied.")).catch(() => toast.error("Copy didn't work; select the address instead."));
  return (
    <div className="pn-stack">
      <section className="workspace-panel">
        <div className="pn-head"><span className="pn-step">Shoppable Pins</span><h2>Your catalogue feed</h2>
          <p className="pn-muted">Each storefront has a feed of its published products: one item per colour and size, with live prices and stock. Pinterest reads it daily and turns each item into a Product Pin.</p></div>
        <ol className="pn-steps">
          <li>Claim your storefront&apos;s website first (Settings tab).</li>
          <li>In Pinterest, open <a href="https://www.pinterest.com/business/catalogs/" target="_blank" rel="noreferrer">Catalogues <ExternalLink size={12} /></a> and choose <b>Add data source</b>.</li>
          <li>Paste the feed address below, choose <b>XML</b>, your currency and country, and save.</li>
        </ol>
        <p className="pn-fine">Each storefront and each single-product store has its own feed. Digital products aren&apos;t in feeds: Product Pins are for things that ship, and Pinterest reviews catalogues against its merchant rules. Promote digital products with ordinary Pins from the Pins tab instead.</p>
        <ul className="pn-feeds">
          {[...data.storefronts.map((s) => ({ ...s, type: "storefront" as const })), ...data.stores.map((s) => ({ ...s, type: "store" as const }))].map((s) => {
            const result = checks[s.id];
            return (
              <li key={s.id}>
                <div className="pn-feed-head"><strong>{s.name}</strong><span className="pn-badge is-kind">{s.type === "store" ? "Single-product store" : "Storefront"}</span>{!s.published && <span className="pn-badge">Not published</span>}</div>
                <div className="pn-copy"><input className="pn-input" readOnly value={s.feedUrl} aria-label={`${s.name} feed address`} onFocus={(e) => e.currentTarget.select()} /><button type="button" className="action-btn is-neutral" onClick={() => void copy(s.feedUrl)}><Copy size={15} /> Copy</button>
                  <button type="button" className="action-btn is-neutral" disabled={busy === s.id} onClick={() => void check(s.id, s.type)}>{busy === s.id ? <LoaderCircle size={15} className="spin" /> : <FileCheck2 size={15} />} Check feed</button></div>
                {result && (!result.available ? <p className="pn-muted">{result.reason}</p> : (
                  <div className="pn-feed-check">
                    <p><b>{result.items}</b> items from <b>{result.products}</b> products{result.currency ? ` in ${result.currency}` : ""}. {result.problems.length === 0 ? "No problems found." : ""}</p>
                    {result.problems.length > 0 && <ul className="pn-problems">{result.problems.map((p) => <li key={p.text} className={`is-${p.level}`}>{p.level === "error" ? <TriangleAlert size={14} /> : <Eye size={14} />} {p.count} × {p.text}</li>)}</ul>}
                    {result.sample.length > 0 && <ul className="pn-mini-grid">{result.sample.map((item) => <li key={item.id}><a href={item.link} target="_blank" rel="noreferrer">{item.image ? <img src={item.image} alt="" loading="lazy" /> : <span className="pn-noimg"><ImageIcon size={18} /></span>}<span>{item.title}</span><small>{money(item.price, item.currency)}</small></a></li>)}</ul>}
                  </div>
                ))}
              </li>
            );
          })}
        </ul>
      </section>
      <section className="workspace-panel">
        <div className="pn-head-row">
          <div className="pn-head"><span className="pn-step">In Pinterest</span><h2>Feeds Pinterest has</h2>
            <p className="pn-muted">The data sources in your Pinterest catalogues, whether Pinterest is processing them, and which ones are PodStore feeds.</p></div>
          {connected && <button type="button" className="action-btn is-neutral" disabled={busy === "feeds"} onClick={() => void loadFeeds()}>{busy === "feeds" ? <LoaderCircle size={15} className="spin" /> : <RefreshCw size={15} />} {feeds === null ? "Check my Pinterest catalogues" : "Check again"}</button>}
        </div>
        {!connected ? <EmptyState icon={<Plug size={18} />} title="Pinterest isn't connected">Connect Pinterest in the Settings tab to see the feeds in your account and their status.</EmptyState> : feeds === null ? (
          <EmptyState icon={<Database size={18} />} title="Not checked yet">PodStore reads your catalogues from Pinterest only when you ask, so this stays quick.</EmptyState>
        ) : feeds.length === 0 ? <EmptyState icon={<Database size={18} />} title="No feeds in Pinterest yet">Add a data source in Pinterest Catalogues with one of the feed addresses above, then check again.</EmptyState> : (
          <table className="pn-table"><thead><tr><th>Name</th><th>Address</th><th>Status</th></tr></thead>
            <tbody>{feeds.map((f) => <tr key={f.id}><td>{f.name}</td><td className="pn-break">{f.location}{data.storefronts.some((s) => s.feedUrl === f.location) && <small className="pn-badge is-ok">PodStore</small>}</td><td>{humanize(f.status || "unknown")}</td></tr>)}</tbody></table>
        )}
        {feedError && <p className="pn-notice is-error" role="alert"><TriangleAlert size={15} /> {feedError}</p>}
      </section>
    </div>
  );
}

function TrialCallout() {
  return (
    <div className="pn-callout" role="status">
      <span className="pn-callout-icon"><ShieldAlert size={18} /></span>
      <div>
        <strong>Trial access: Pins are visible only to you for now</strong>
        <p>Pinterest is reviewing PodStore&apos;s app. Until it&apos;s approved, Pins published from PodStore show only on your own Pinterest account. Trends, the catalogue feed, the tag and purchase tracking already work for everyone.</p>
      </div>
    </div>
  );
}

function EmptyState({ icon, title, children, action }: { icon: React.ReactNode; title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="pn-empty-state">
      <span className="pn-empty-icon">{icon}</span>
      <div><strong>{title}</strong><p>{children}</p></div>
      {action && <div className="pn-empty-action">{action}</div>}
    </div>
  );
}

// ---------- Pins ----------

type Product = { id: string; storefrontId: string | null; storefrontName: string; kind: "physical" | "digital"; name: string; tagline: string; url: string; price: number | null; currency: string; images: { url: string; label: string }[] };
type Board = { id: string; name: string; privacy: string; pins: number | null };
type PinItem = Overview["pins"][number];
type Draft = { id?: string; productId: string; imageUrl: string; title: string; description: string; altText: string; boardId: string; boardName: string; campaign: string };
const CAMPAIGNS = ["Christmas", "Valentine's Day", "Mother's Day", "Father's Day", "Halloween", "Back to school", "Black Friday", "Spring", "Summer"];
const blankDraft: Draft = { productId: "", imageUrl: "", title: "", description: "", altText: "", boardId: "", boardName: "", campaign: "" };

function PinsTab({ data, connected, busy, act, seed, clearSeed }: {
  data: Overview; connected: boolean; busy: string | null; seed: PinSeed | null; clearSeed: () => void;
  act: (action: string, body?: Record<string, unknown>, key?: string, success?: string) => Promise<boolean>;
}) {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [boards, setBoards] = useState<Board[] | null>(data.boards?.ok ? data.boards.value : null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loading, setLoading] = useState<string | null>(null);
  const [newBoard, setNewBoard] = useState("");
  const [suggestions, setSuggestions] = useState<string[] | null>(null);
  const [scheduling, setScheduling] = useState<{ id: string; at: string } | null>(null);
  const [stats, setStats] = useState<Record<string, { impressions: number | null; saves: number | null; pinClicks: number | null; outboundClicks: number | null } | { error: string }>>({});
  const product = products?.find((p) => p.id === draft?.productId) ?? null;
  const limit = data.connection?.dailyPinLimit ?? 10;

  async function start(existing?: PinItem) {
    setLoading("products");
    try {
      const [p, b] = await Promise.all([
        products ? Promise.resolve({ products }) : call<{ products: Product[] }>({ action: "products" }),
        boards || !connected ? Promise.resolve({ boards: boards ?? [] }) : call<{ boards: Board[] }>({ action: "boards" }),
      ]);
      setProducts(p.products); setBoards(b.boards);
      setSuggestions(null);
      if (existing) setDraft({ id: existing.id, productId: existing.productId ?? "", imageUrl: existing.imageUrl, title: existing.title, description: existing.description, altText: existing.altText, boardId: existing.boardId ?? "", boardName: existing.boardName ?? "", campaign: existing.campaign ?? "" });
      else {
        const chosen = seed?.productId ? p.products.find((x) => x.id === seed.productId) : undefined;
        setDraft(chosen
          ? { ...blankDraft, productId: chosen.id, imageUrl: chosen.images[0]?.url ?? "", title: chosen.name.slice(0, PIN_TITLE_MAX), description: (seed?.keyword ? `${seed.keyword} ` : chosen.tagline).slice(0, PIN_DESCRIPTION_MAX), altText: `${chosen.name}${chosen.tagline ? `: ${chosen.tagline}` : ""}`.slice(0, PIN_ALT_MAX) }
          : { ...blankDraft, description: seed?.keyword ? `${seed.keyword} ` : "" });
        if (seed?.productId && !chosen) toast.error("That product isn't published, so it can't have a Pin yet.");
      }
      clearSeed();
    } catch (e) { toast.error((e as Error).message); } finally { setLoading(null); }
  }
  // "Draft a Pin" from the Research hub arrives with a product: open the composer on it once, after mount.
  useEffect(() => {
    if (!seed?.productId) return;
    const timer = setTimeout(() => void start(), 0);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once for the product in the link
  }, []);

  function chooseProduct(id: string) {
    const p = products?.find((x) => x.id === id);
    if (!p || !draft) return;
    setDraft({ ...draft, productId: id, imageUrl: p.images[0]?.url ?? "", title: draft.title || p.name.slice(0, PIN_TITLE_MAX), description: draft.description || p.tagline.slice(0, PIN_DESCRIPTION_MAX), altText: draft.altText || `${p.name}${p.tagline ? `: ${p.tagline}` : ""}`.slice(0, PIN_ALT_MAX) });
    setSuggestions(null);
  }
  async function suggest() {
    if (!product) return;
    setLoading("suggest");
    try {
      const words = product.name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4).slice(0, 3);
      const r = await call<TrendResult<KeywordTrend>>({ action: "keywords", region: "US", type: "monthly", keywords: words.length ? words : [product.name.slice(0, 40)], limit: 12 });
      setSuggestions(r.items.map((t) => t.keyword).filter((k) => !protectedTerms(k).length).slice(0, 10));
    } catch (e) { toast.error((e as Error).message); } finally { setLoading(null); }
  }
  async function createBoard() {
    if (newBoard.trim().length < 2) return;
    setLoading("board");
    try {
      const r = await call<{ board: { id: string; name: string } }>({ action: "createBoard", name: newBoard.trim() });
      setBoards((b) => [...(b ?? []), { id: r.board.id, name: r.board.name, privacy: "PUBLIC", pins: 0 }]);
      if (draft) setDraft({ ...draft, boardId: r.board.id, boardName: r.board.name });
      setNewBoard("");
      toast.success("Board created.");
    } catch (e) { toast.error((e as Error).message); } finally { setLoading(null); }
  }
  async function saveDraft() {
    if (!draft) return;
    const ok = await act(draft.id ? "updatePin" : "createPin", { ...draft }, "save", draft.id ? "Draft updated. Approve it again to schedule." : "Draft saved. Approve it to schedule.");
    if (ok) setDraft(null);
  }
  function openSchedule(id: string) {
    const at = new Date(Date.now() + 60 * 60_000);
    at.setMinutes(0, 0, 0);
    const local = new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
    setScheduling({ id, at: local });
  }
  async function loadStats(ids: string[]) {
    setLoading("stats");
    try { const r = await call<{ stats: typeof stats }>({ action: "pinStats", ids }); setStats((s) => ({ ...s, ...r.stats })); }
    catch (e) { toast.error((e as Error).message); } finally { setLoading(null); }
  }

  const groups: { key: string; title: string; items: PinItem[] }[] = [
    { key: "draft", title: "Drafts: waiting for your approval", items: data.pins.filter((p) => p.status === "draft") },
    { key: "failed", title: "Need attention", items: data.pins.filter((p) => p.status === "failed") },
    { key: "scheduled", title: "Approved and scheduled", items: data.pins.filter((p) => p.status === "scheduled" || p.status === "publishing").sort((a, b) => (a.scheduledAt ?? "").localeCompare(b.scheduledAt ?? "")) },
    { key: "published", title: "Published", items: data.pins.filter((p) => p.status === "published") },
    { key: "cancelled", title: "Cancelled", items: data.pins.filter((p) => p.status === "cancelled") },
  ];
  const boardItems = (boards ?? []).map((b) => ({ value: b.id, label: `${b.name}${b.privacy === "SECRET" ? " (secret)" : ""}` }));

  return (
    <div className="pn-stack">
      {data.accessTier === "trial" && <TrialCallout />}
      <section className="workspace-panel">
        <div className="pn-head-row">
          <div className="pn-head"><span className="pn-step">Content studio</span><h2>Pins from your products</h2>
            <p className="pn-muted">Write a Pin, then approve it and choose when it goes out. Nothing is published without your approval, and editing an approved Pin sends it back to draft.</p></div>
          {!draft && <button type="button" className="action-btn is-primary" disabled={loading === "products"} onClick={() => void start()}>{loading === "products" ? <LoaderCircle size={15} className="spin" /> : <Plus size={15} />} New Pin</button>}
        </div>
        {!draft && (
          <ol className="pn-flow" aria-label="How a Pin goes out">
            <li><span className="pn-flow-icon"><PencilLine size={16} /></span><div><strong>Write</strong><small>Pick a product, one of its 2:3 designs, a title and a board.</small></div></li>
            <li><span className="pn-flow-icon"><CalendarClock size={16} /></span><div><strong>Approve</strong><small>Choose the day and time. Edits send it back to draft.</small></div></li>
            <li><span className="pn-flow-icon"><Send size={16} /></span><div><strong>Publish</strong><small>PodStore posts it at the next daily run, or now if you choose.</small></div></li>
          </ol>
        )}
        {seed?.keyword && !seed.productId && !draft && <p className="pn-notice is-info"><Sparkles size={15} /> Ready to use &ldquo;{seed.keyword}&rdquo; in a Pin. Press New Pin.</p>}
        {draft && products && (
          <div className="pn-composer">
            {products.length === 0 ? <p className="pn-muted">Publish a product first: a storefront product, a single-product store or a digital product. Pins link to its page.</p> : (
              <>
                <Pick label="Product" value={draft.productId || "none"} onChange={(v) => chooseProduct(v)} options={[{ value: "none", label: "Choose a product" }, ...products.map((p) => ({ value: p.id, label: `${p.name} · ${p.storefrontName}` }))]} />
                {product?.kind === "digital" && <p className="pn-fine">A digital product gets an ordinary Pin linking to its page. It isn&apos;t a Product Pin: those come from catalogue feeds, which only list things that ship.</p>}
                {product && (
                  <>
                    <fieldset className="pn-pictures"><legend>Picture</legend>
                      {product.images.map((img) => (
                        <label key={img.url} className={draft.imageUrl === img.url ? "is-chosen" : ""}>
                          <input type="radio" name="pin-image" checked={draft.imageUrl === img.url} onChange={() => setDraft({ ...draft, imageUrl: img.url })} />
                          <img src={img.url} alt={img.label} loading="lazy" /><span>{img.label.replace("PodStore pin design: ", "Design: ")}</span>
                        </label>
                      ))}
                    </fieldset>
                    <p className="pn-fine">The three designs are made by PodStore at 1000 × 1500 (Pinterest&apos;s 2:3) from your product&apos;s photo, name and price. Use a different picture for each Pin of the same product.</p>
                    <div className="pn-form">
                      <label className="pn-field"><span>Title <small>{draft.title.length}/{PIN_TITLE_MAX}</small></span><input className="pn-input" maxLength={PIN_TITLE_MAX} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></label>
                      <label className="pn-field"><span>Description <small>{draft.description.length}/{PIN_DESCRIPTION_MAX}</small></span><textarea className="pn-input" rows={4} maxLength={PIN_DESCRIPTION_MAX} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label>
                      <div className="pn-suggest">
                        <button type="button" className="action-btn is-neutral" disabled={!connected || loading === "suggest"} onClick={() => void suggest()}>{loading === "suggest" ? <LoaderCircle size={15} className="spin" /> : <Sparkles size={15} />} Suggest searches people use</button>
                        {suggestions && (suggestions.length ? <p className="pn-chips">{suggestions.map((s) => <button key={s} type="button" onClick={() => setDraft({ ...draft, description: `${draft.description.trim()} ${s}`.trim().slice(0, PIN_DESCRIPTION_MAX) })}>+ {s}</button>)}</p> : <span className="pn-muted">No related trending searches this month.</span>)}
                        <small className="pn-fine">From Pinterest Trends (US, this month). Add one or two that truly describe the product; stuffing keywords hurts Pins.</small>
                      </div>
                      <label className="pn-field"><span>Alt text (for screen readers) <small>{draft.altText.length}/{PIN_ALT_MAX}</small></span><input className="pn-input" maxLength={PIN_ALT_MAX} value={draft.altText} onChange={(e) => setDraft({ ...draft, altText: e.target.value })} /></label>
                      <div className="pn-two">
                        {connected ? (boards && boards.length > 0
                          ? <Pick label="Board" value={draft.boardId || "none"} onChange={(v) => { const b = boards.find((x) => x.id === v); setDraft({ ...draft, boardId: b?.id ?? "", boardName: b?.name ?? "" }); }} options={[{ value: "none", label: "Choose a board" }, ...boardItems]} />
                          : <p className="pn-muted">No boards yet: create one.</p>) : <p className="pn-muted">Connect Pinterest to choose a board.</p>}
                        {connected && <label className="pn-field"><span>New board</span><span className="pn-inline"><input className="pn-input" maxLength={180} value={newBoard} placeholder="e.g. Christmas gift ideas" onChange={(e) => setNewBoard(e.target.value)} /><button type="button" className="action-btn is-neutral" disabled={loading === "board" || newBoard.trim().length < 2} onClick={() => void createBoard()}>{loading === "board" ? <LoaderCircle size={15} className="spin" /> : <Plus size={15} />} Create</button></span></label>}
                      </div>
                      <label className="pn-field"><span>Campaign (optional)</span><input className="pn-input" list="pn-campaigns" maxLength={60} value={draft.campaign} placeholder="Christmas" onChange={(e) => setDraft({ ...draft, campaign: e.target.value })} /><datalist id="pn-campaigns">{CAMPAIGNS.map((c) => <option key={c} value={c} />)}</datalist></label>
                      <p className="pn-fine">Links go to the product page with utm_source=pinterest{draft.campaign ? ` and the campaign name` : ""}.</p>
                    </div>
                  </>
                )}
              </>
            )}
            <div className="pn-row-actions">
              <button type="button" className="action-btn is-primary" disabled={busy === "save" || !draft.productId || !draft.imageUrl} onClick={() => void saveDraft()}>{busy === "save" ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />} {draft.id ? "Save changes" : "Save draft"}</button>
              <button type="button" className="action-btn is-neutral" onClick={() => setDraft(null)}>Cancel</button>
            </div>
          </div>
        )}
      </section>

      <section className="workspace-panel">
        <div className="pn-head-row">
          <div className="pn-head"><span className="pn-step">Calendar</span><h2>Your Pins</h2><p className="pn-muted">Scheduled Pins go out at the next publishing run after their time (PodStore runs it daily, about 15:00 UTC), up to {limit} a day. You can also publish one now.</p></div>
          {connected && data.pins.some((p) => p.status === "scheduled") && <button type="button" className="action-btn is-neutral" disabled={!!busy} onClick={() => void act("publishDue", {}, "due")}>{busy === "due" ? <LoaderCircle size={15} className="spin" /> : <Send size={15} />} Publish due Pins now</button>}
        </div>
        {data.pins.length === 0 ? <EmptyState icon={<Pin size={18} />} title="No Pins yet" action={!draft ? <button type="button" className="action-btn is-primary" disabled={loading === "products"} onClick={() => void start()}>{loading === "products" ? <LoaderCircle size={15} className="spin" /> : <Plus size={15} />} New Pin</button> : undefined}>Drafts, scheduled and published Pins show here, grouped by status.</EmptyState> : groups.filter((g) => g.items.length).map((g) => (
          <div key={g.key} className="pn-pin-group">
            <h3>{g.title} <small>{g.items.length}</small>{g.key === "published" && connected && <button type="button" className="action-btn is-neutral pn-mini" disabled={loading === "stats"} onClick={() => void loadStats(g.items.slice(0, 10).map((p) => p.id))}>{loading === "stats" ? <LoaderCircle size={13} className="spin" /> : <LineChart size={13} />} Load stats (latest 10)</button>}</h3>
            <ul className="pn-pins">
              {g.items.map((p) => {
                const st = stats[p.id];
                return (
                  <li key={p.id}>
                    <img src={p.imageUrl} alt="" loading="lazy" />
                    <div className="pn-pin-body">
                      <strong>{p.title || "Untitled Pin"}</strong>
                      <small>{p.boardName ? `Board: ${p.boardName}` : "No board yet"}{p.campaign ? ` · ${p.campaign}` : ""}</small>
                      <small><span className={`pn-badge is-${p.status}`}>{PIN_STATUS_LABELS[p.status]}</span> {p.status === "scheduled" ? `for ${when(p.scheduledAt)}` : p.status === "published" ? when(p.publishedAt) : `created ${when(p.createdAt)}`}{p.approvedAt && p.status !== "draft" ? ` · approved ${when(p.approvedAt)}` : ""}</small>
                      {p.lastError && <small className="pn-error"><TriangleAlert size={12} /> {p.lastError}</small>}
                      {st && ("error" in st ? <small className="pn-error">{st.error}</small> : <small className="pn-stats">{count(st.impressions)} impressions · {count(st.saves)} saves · {count(st.pinClicks)} Pin clicks · {count(st.outboundClicks)} outbound clicks <em>(Pinterest, up to 90 days)</em></small>)}
                      {scheduling?.id === p.id && (
                        <div className="pn-schedule">
                          <label className="pn-field"><span>Publish at (your time)</span><input className="pn-input" type="datetime-local" value={scheduling.at} onChange={(e) => setScheduling({ id: p.id, at: e.target.value })} /></label>
                          <button type="button" className="action-btn is-primary" disabled={!!busy} onClick={() => void act("approvePin", { id: p.id, scheduledAt: new Date(scheduling.at).toISOString() }, `ap${p.id}`, "Approved and scheduled.").then((ok) => { if (ok) setScheduling(null); })}>{busy === `ap${p.id}` ? <LoaderCircle size={15} className="spin" /> : <CalendarClock size={15} />} Approve for this time</button>
                          <button type="button" className="action-btn is-neutral" onClick={() => setScheduling(null)}>Cancel</button>
                        </div>
                      )}
                    </div>
                    <div className="pn-pin-actions">
                      {["draft", "failed", "cancelled"].includes(p.status) && connected && scheduling?.id !== p.id && <>
                        <button type="button" className="action-btn is-primary" disabled={!!busy || !p.boardId} title={p.boardId ? undefined : "Choose a board first (Edit)"} onClick={() => openSchedule(p.id)}><CalendarClock size={15} /> Approve and schedule</button>
                        <button type="button" className="action-btn is-neutral" disabled={!!busy || !p.boardId} onClick={() => void act("approvePin", { id: p.id, publishNow: true }, `now${p.id}`, "Approved and sent to Pinterest.")}>{busy === `now${p.id}` ? <LoaderCircle size={15} className="spin" /> : <Send size={15} />} Approve and publish now</button>
                      </>}
                      {["draft", "scheduled", "failed", "cancelled"].includes(p.status) && <button type="button" className="action-btn is-neutral" disabled={!!busy} onClick={() => void start(p)}>Edit</button>}
                      {["draft", "scheduled", "failed"].includes(p.status) && <button type="button" className="action-btn is-neutral" disabled={!!busy} onClick={() => void act("cancelPin", { id: p.id }, `c${p.id}`, "Cancelled.")}><X size={15} /> Cancel</button>}
                      {["draft", "cancelled", "failed"].includes(p.status) && <button type="button" className="action-btn is-neutral pn-danger" disabled={!!busy} aria-label="Delete" onClick={() => void act("deletePin", { id: p.id }, `d${p.id}`, "Deleted.")}><Trash2 size={15} /></button>}
                      {p.pinId && <a className="action-btn is-neutral" href={`https://www.pinterest.com/pin/${p.pinId}/`} target="_blank" rel="noreferrer"><ExternalLink size={15} /> View</a>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </section>
    </div>
  );
}

// ---------- Settings ----------

function SettingsTab({ data, busy, act }: { data: Overview; busy: string | null; act: (action: string, body?: Record<string, unknown>, key?: string, success?: string) => Promise<boolean> }) {
  const [limit, setLimit] = useState(String(data.connection?.dailyPinLimit ?? 10));
  return (
    <div className="pn-stack">
      {data.storefronts.map((s) => <StorefrontSettings key={s.id} s={s} busy={busy} act={act} />)}
      {data.connection && (
        <section className="workspace-panel">
          <div className="pn-head"><span className="pn-step">Publishing</span><h2>Daily Pin limit</h2><p className="pn-muted">The most approved Pins PodStore publishes for you in a day. Steady, varied pinning does better on Pinterest than bursts; this limit doesn&apos;t replace following Pinterest&apos;s guidelines.</p></div>
          <div className="pn-inline">
            <Pick label="Pins a day" value={limit} onChange={setLimit} options={[1, 2, 3, 5, 8, 10, 15, 20, 25].map((n) => ({ value: String(n), label: String(n) }))} />
            <button type="button" className="action-btn is-primary" disabled={!!busy || limit === String(data.connection.dailyPinLimit)} onClick={() => void act("pinLimit", { limit: Number(limit) }, "limit", "Saved.")}>Save</button>
          </div>
        </section>
      )}
      <section className="workspace-panel">
        <div className="pn-head"><span className="pn-step">Delivery log</span><h2>Purchases sent to Pinterest</h2><p className="pn-muted">Each paid storefront order is sent once. No customer details are kept here. Outside the live site, events go to Pinterest&apos;s test mode and aren&apos;t counted.</p></div>
        {data.events.length === 0 ? <p className="pn-muted">Nothing sent yet.</p> : (
          <table className="pn-table">
            <thead><tr><th>When</th><th>Value</th><th>Status</th><th>Pinterest click</th><th>Note</th></tr></thead>
            <tbody>{data.events.map((e) => (
              <tr key={e.id}><td>{when(e.createdAt)}</td><td>{money(e.value, e.currency ?? "USD")}</td><td><span className={`pn-badge is-${e.status}`}>{humanize(e.status)}{e.test ? " (test)" : ""}</span></td><td>{e.clickId ? "Yes" : "No"}</td><td className="pn-break">{e.message ?? (e.httpStatus ? `HTTP ${e.httpStatus}` : "")}</td></tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </div>
  );
}

function StorefrontSettings({ s, busy, act }: { s: Overview["storefronts"][number]; busy: string | null; act: (action: string, body?: Record<string, unknown>, key?: string, success?: string) => Promise<boolean> }) {
  const [verifyCode, setVerifyCode] = useState(s.verifyCode);
  const [saveButton, setSaveButton] = useState(s.saveButton);
  const [tagId, setTagId] = useState(s.tagId);
  const [adAccountId, setAdAccountId] = useState(s.adAccountId);
  const [token, setToken] = useState("");
  const [clearToken, setClearToken] = useState(false);
  const dirty = verifyCode !== s.verifyCode || saveButton !== s.saveButton || tagId !== s.tagId || adAccountId !== s.adAccountId || !!token || clearToken;
  const key = `sf${s.id}`;
  return (
    <section className="workspace-panel">
      <div className="pn-head"><span className="pn-step">Storefront</span><h2>{s.name}</h2><p className="pn-muted"><a href={s.url} target="_blank" rel="noreferrer">{s.url} <ExternalLink size={12} /></a></p></div>
      <div className="pn-settings">
        <div>
          <h3><BadgeCheck size={15} /> Claim this website</h3>
          <p className="pn-fine">In Pinterest: Settings › Claimed accounts › Websites › Claim, enter <b>{s.url.replace(/^https:\/\//, "")}</b>, choose <b>Add HTML tag</b> and paste the tag or its code here. Save, then press Verify in Pinterest. A custom domain is the strongest claim; a storefront address on PodStore is claimed as a subpath. A claimed website doesn&apos;t by itself make you a Verified Merchant: Pinterest reviews that separately.</p>
          <label className="pn-field"><span>Verification code</span><input className="pn-input" value={verifyCode} maxLength={200} placeholder='<meta name="p:domain_verify" content="…"/> or just the code' onChange={(e) => setVerifyCode(e.target.value)} /></label>
        </div>
        <div>
          <h3><Pin size={15} /> Save button</h3>
          <label className="pn-switch-row"><Switch checked={saveButton} onCheckedChange={(v) => setSaveButton(v === true)} aria-label="Show the Pinterest Save button on product pages" /><span>Show a Save button under each product&apos;s photos. It&apos;s a plain link (no Pinterest script), so it doesn&apos;t slow the page or track anyone.</span></label>
        </div>
        <div>
          <h3><LineChart size={15} /> Pinterest tag</h3>
          <p className="pn-fine">Ads Manager › Conversions › Tag manager. The tag records page visits, add to bag and checkout; shoppers who opt out or send Global Privacy Control aren&apos;t tracked, and your privacy policy should say you use it.</p>
          <label className="pn-field"><span>Tag ID</span><input className="pn-input" inputMode="numeric" value={tagId} maxLength={16} placeholder="2612345678901" onChange={(e) => setTagId(e.target.value.replace(/\s/g, ""))} /></label>
        </div>
        <div>
          <h3><Send size={15} /> Server-side purchases (Conversions API)</h3>
          <p className="pn-fine">Sends each paid order to Pinterest from our server too, with the same event ID as the tag, so ad blockers don&apos;t hide sales and Pinterest counts each one once. Generate the token in Ads Manager › Conversions › Conversion access token. It&apos;s stored encrypted and never shown again.</p>
          <div className="pn-two">
            <label className="pn-field"><span>Ad account ID</span><input className="pn-input" inputMode="numeric" value={adAccountId} maxLength={20} placeholder="549765432109" onChange={(e) => setAdAccountId(e.target.value.replace(/\s/g, ""))} /></label>
            <label className="pn-field"><span>Conversion access token {s.hasConversionToken && !clearToken && <small className="pn-badge is-ok">Saved</small>}</span><input className="pn-input" type="password" autoComplete="off" value={token} placeholder={s.hasConversionToken ? "Paste a new token to replace it" : "Paste the token"} onChange={(e) => { setToken(e.target.value); setClearToken(false); }} /></label>
          </div>
          {s.hasConversionToken && <label className="pn-switch-row"><Switch checked={clearToken} onCheckedChange={(v) => { setClearToken(v === true); if (v) setToken(""); }} aria-label="Remove the saved token" /><span>Remove the saved token (stops server-side purchases)</span></label>}
        </div>
      </div>
      <div className="pn-row-actions">
        <button type="button" className="action-btn is-primary" disabled={!!busy || !dirty} onClick={() => void act("storefront", { storefrontId: s.id, verifyCode, saveButton, tagId, adAccountId, conversionToken: token, clearConversionToken: clearToken }, key, "Saved.").then((ok) => { if (ok) { setToken(""); setClearToken(false); } })}>{busy === key ? <LoaderCircle size={15} className="spin" /> : <Check size={15} />} Save settings</button>
      </div>
    </section>
  );
}
