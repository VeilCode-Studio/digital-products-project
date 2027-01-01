"use client";
import { Fragment, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, CircleHelp, ExternalLink, Globe, Info, Link as LinkIcon, Search, SquarePlus, Store } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { canPreview, DomainPanel, DomainSearchResult, DomainStatus, domainStage, STAGE_LABELS, targetPart, type DomainPanelMode } from "@/components/domain-panel";
import { DomainEffects, type EffectsState } from "@/components/domain-effects";
import { settled } from "@/lib/domain-stage";
import { DomainRenewalDialog } from "@/components/domain-renewal-dialog";
import { ExpiringDomains } from "@/components/domain-renewals";
import type { OwnedDomain } from "@/lib/domain-renewal-rules";
import { DomainPurchaseDialog } from "@/components/domain-purchase-dialog";
import { DomainPurchases } from "@/components/domain-purchases";
import { DOMAIN_SALES_CLOSED, type DomainPurchaseRecord } from "@/lib/domain-purchase-text";
import { DomainRegistrationDialog } from "@/components/domain-registration-dialog";
import type { ChannelAlert } from "@/lib/ads-tracking";
import type { DomainQuote, DomainRow, DomainStage, DomainTarget } from "@/lib/domain-types";

type Tab = "all" | "attention" | "connected";
const TABS: { key: Tab; label: string }[] = [{ key: "all", label: "All domains" }, { key: "attention", label: "Needs attention" }, { key: "connected", label: "Connected" }];
const STATUSES = [{ value: "all", label: "All statuses" }, ...(Object.keys(STAGE_LABELS) as DomainStage[]).map((value) => ({ value, label: STAGE_LABELS[value] }))];
const SIZES = [10, 25, 50].map((n) => ({ value: String(n), label: String(n) }));
const ACTIONS: Record<DomainStage, string> = { connected: "Manage", redirect: "Manage", dns: "Complete setup", verifying: "View progress", ready: "Switch", broken: "Fix it" };
const roleOf = (domain: DomainRow) => domain.role ?? "primary";

// Wide enough for the panel to sit beside the list instead of over it.
const WIDE = "(min-width: 1240px)";
const watchWide = (change: () => void) => { const media = window.matchMedia(WIDE); media.addEventListener("change", change); return () => media.removeEventListener("change", change); };

async function call(body: object) {
  const response = await fetch("/api/admin/domains", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Couldn't complete that request. Please try again.");
  return data;
}

const targetOf = (domain: DomainRow) => domain.product_id ?? `storefront:${domain.storefront_id}`;
/** A long address wraps at its dots rather than in the middle of a word. */
const Breakable = ({ text }: { text: string }) => <>{text.split(".").map((part, i) => <Fragment key={i}>{i > 0 && <>.<wbr /></>}{part}</Fragment>)}</>;

function Filter({ label, value, items, onChange }: { label: string; value: string; items: { value: string; label: string }[]; onChange: (value: string) => void }) {
  return (
    <Select items={items} value={value} onValueChange={(v) => { if (v) onChange(String(v)); }}>
      <SelectTrigger className="es-select" aria-label={label}><SelectValue /></SelectTrigger>
      <SelectContent>{items.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
    </Select>
  );
}

/** /admin/domains: every storefront address in the workspace, with a panel to connect, check and remove them. */
export function DomainsView({ domains: saved, products: targets, ready, purchasePreview, selectedProduct, paymentTest = false, connectionNotice, purchaseMode = null, now: loadedAt, notice, alerts = [], salesClosed = false, purchases = [], owned = [], renewalsClosed = false, renew = null }: {
  domains: DomainRow[]; products: DomainTarget[]; ready: boolean; purchasePreview: boolean; selectedProduct?: string; paymentTest?: boolean;
  connectionNotice?: string; purchaseMode?: "sandbox" | "live" | null; now: number; notice?: ReactNode; alerts?: ChannelAlert[];
  /** Domains can't be bought right now, for any merchant. */ salesClosed?: boolean; purchases?: DomainPurchaseRecord[];
  /** Domains registered through PodStore, and the one to renew on arrival from a reminder email. */ owned?: OwnedDomain[]; renewalsClosed?: boolean; renew?: string | null;
}) {
  const router = useRouter(), [dock, setDock] = useState<HTMLDivElement | null>(null);
  const docked = useSyncExternalStore(watchWide, () => window.matchMedia(WIDE).matches, () => true);
  const [results, setResults] = useState<Record<string, DomainRow>>({}), [gone, setGone] = useState<string[]>([]);
  // The server's copy catches up on refresh, so the newer check wins.
  const fresh = (row: DomainRow) => { const mine = results[row.id]; return mine && (mine.checked_at ?? "") >= (row.checked_at ?? "") ? { ...mine, bought: row.bought, sender: row.sender } : row; };
  const domains = [...saved.map(fresh), ...Object.values(results).filter((r) => !saved.some((s) => s.id === r.id))].filter((d) => !gone.includes(d.id));
  const find = (domain: DomainRow) => targets.find((t) => t.id === targetOf(domain));
  // A store that went back to its PodStore address keeps its old domains, and can still connect another.
  const free = targets.filter((t) => !domains.some((d) => targetOf(d) === t.id && roleOf(d) !== "previous"));
  const familyOf = (domain: DomainRow | null) => {
    const theirs = domain ? domains.filter((d) => targetOf(d) === targetOf(domain)) : [];
    return { primary: theirs.find((d) => roleOf(d) === "primary") ?? null, next: theirs.find((d) => roleOf(d) === "next") ?? null, previous: theirs.filter((d) => roleOf(d) === "previous") };
  };

  // Links from a store or product open its domain, or the form with that store chosen.
  const asked = targets.find((t) => t.id === selectedProduct), theirs = asked && (saved.find((d) => targetOf(d) === asked.id && roleOf(d) === "primary") ?? saved.find((d) => targetOf(d) === asked.id && roleOf(d) === "next"));
  const [panel, setPanel] = useState<{ mode: DomainPanelMode; id: string; open: boolean }>(theirs ? { mode: "details", id: theirs.id, open: true } : { mode: "connect", id: "", open: !!asked });
  const [chosen, setChosen] = useState(asked && !theirs ? asked.id : ""), [hostname, setHostname] = useState("");
  const [busy, setBusy] = useState<string | null>(null), [error, setError] = useState(""), [now, setNow] = useState(loadedAt);
  const [tab, setTab] = useState<Tab>("all"), [text, setText] = useState(""), [store, setStore] = useState("all"), [status, setStatus] = useState("all");
  const [size, setSize] = useState(25), [wantedPage, setWantedPage] = useState(1);
  const [search, setSearch] = useState(""), [quote, setQuote] = useState<DomainQuote | null>(null);
  const [review, setReview] = useState(false), [requestId, setRequestId] = useState("");
  const [removing, setRemoving] = useState(false), [renewing, setRenewing] = useState(renewalsClosed ? null : renew);
  const [newHost, setNewHost] = useState(""), [effects, setEffects] = useState<EffectsState>(null);
  const [switching, setSwitching] = useState<{ id: string; to: "domain" | "podstore"; open: boolean } | null>(null);

  const connected = domains.filter((d) => settled(domainStage(d))).length;
  const counts: Record<Tab, number> = { all: domains.length, attention: domains.length - connected, connected };
  const wanted = text.trim().toLowerCase();
  const rows = domains
    .filter((d) => tab === "all" || (tab === "connected") === settled(domainStage(d)))
    .filter((d) => (status === "all" || domainStage(d) === status) && (store === "all" || targetOf(d) === store))
    .filter((d) => !wanted || d.hostname.includes(wanted) || !!find(d)?.name.toLowerCase().includes(wanted));
  const pages = Math.max(1, Math.ceil(rows.length / size)), page = Math.min(wantedPage, pages), shown = rows.slice((page - 1) * size, page * size);
  const stores = [{ value: "all", label: "All stores" }, ...targets.filter((t) => domains.some((d) => targetOf(d) === t.id)).map((t) => ({ value: t.id, label: t.name }))];
  // Storefronts are what "stores" means here; a workspace without any counts its single-product stores.
  const kind = targets.some((t) => t.kind === "site") ? "site" : "physical", bare = free.filter((t) => t.kind === kind);

  const active = domains.find((d) => d.id === panel.id) ?? null;
  const targetId = free.some((t) => t.id === chosen) ? chosen : (free[0]?.id ?? "");
  const family = familyOf(active), moving = switching ? domains.find((d) => d.id === switching.id) ?? null : null;
  const show = (mode: DomainPanelMode, id = "") => { setError(""); setPanel({ mode, id, open: true }); };
  const close = () => setPanel((p) => ({ ...p, open: false }));
  const clear = () => { setTab("all"); setText(""); setStore("all"); setStatus("all"); setWantedPage(1); };
  const filter = (set: (value: string) => void) => (value: string) => { set(value); setWantedPage(1); };

  async function run(key: string, body: object, done: (data: Awaited<ReturnType<typeof call>>) => void) {
    if (busy) return;
    setBusy(key); setError("");
    try { done(await call(body)); } catch (failure) { setError(failure instanceof Error ? failure.message : "Please try again."); }
    setBusy(null); setNow(new Date().getTime()); router.refresh();
  }
  const keep = (domain: DomainRow) => setResults((all) => ({ ...all, [domain.id]: { ...domain, bought: false } }));
  const check = (domain: DomainRow) => void run(domain.id, { action: "check", id: domain.id }, (data) => {
    keep(data.domain);
    if (data.domain.status === "active") toast.success("Domain connected", { description: "Published stores can now use this address." });
    else toast.info(data.domain.dns ? "DNS is ready" : "Records not found yet", { description: data.domain.dns ? "HTTPS is being set up. Check again in a few minutes." : "New records can take a while to show up. Check again later." });
  });
  const loadEffects = async (id: string) => {
    setEffects(null);
    try { const { hostname, effects: list } = await call({ action: "effects", id }); setEffects({ id, hostname, list }); }
    catch (failure) { setEffects({ id, error: failure instanceof Error ? failure.message : "This couldn't be loaded." }); }
  };
  const startChange = () => { if (!active) return; setNewHost(""); show("change", active.id); void loadEffects(active.id); };
  const change = () => void run("change", { action: "change", productId: active ? targetOf(active) : "", hostname: newHost }, (data) => {
    keep(data.domain); show("details", data.domain.id);
    toast.success("New domain added", { description: data.domain.status === "active" ? "It's verified and secure. Switch when you're ready." : "Your store hasn't moved. Now add the DNS records shown in the panel." });
  });
  const askSwitch = (to: "domain" | "podstore") => { if (!active) return; setError(""); setSwitching({ id: active.id, to, open: true }); void loadEffects(active.id); };
  const doSwitch = () => {
    if (!moving || !switching) return;
    const name = switching.to === "podstore" ? "its PodStore address" : moving.hostname;
    void run("switch", { action: "switch", id: moving.id, to: switching.to }, (data: { domains: DomainRow[] }) => {
      setResults((all) => ({ ...all, ...Object.fromEntries(data.domains.map((row) => [row.id, { ...row, dns: domains.find((d) => d.id === row.id)?.dns ?? true, bought: false }])) }));
      setSwitching((s) => s && { ...s, open: false }); show("details", moving.id);
      toast.success(`Your store is now at ${name}`, { description: "Old links open the same pages there." });
    });
  };
  const searchFor = (name: string) => { setQuote(null); void run("search", { action: "search", hostname: name }, (data) => setQuote(data.quotes[0] ?? null)); };
  // A new purchase, reviewed from the start: the price and availability may have changed.
  const tryAgain = (name: string) => { setSearch(name); show("buy"); searchFor(name); };
  const connect = () => void run("connect", { action: "connect", productId: targetId, hostname }, (data) => {
    keep(data.domain); setHostname(""); setPanel({ mode: "details", id: data.domain.id, open: true });
    if (data.domain.status === "active") toast.success("Domain connected"); else toast.success("Domain added", { description: "Now add the DNS records shown in the panel." });
  });
  const testPayment = async () => {
    if (busy || !quote) return;
    setBusy("payment"); setError("");
    try {
      const response = await fetch("/api/admin/domain-checkout", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId, hostname: quote.domain, expectedPrice: quote.price, expectedRenewalPrice: quote.renewalPrice, expectedYears: quote.years }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not start the test checkout. Try again.");
      window.location.assign(result.url);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not start checkout."); setBusy(null); }
  };

  const term = active ? owned.find((d) => d.hostname === active.hostname || active.hostname.endsWith(`.${d.hostname}`)) : undefined;
  const switchingFrom = familyOf(moving).primary?.hostname;
  const quoted = canPreview(quote);
  const intro = purchaseMode === "sandbox" ? "Try the full purchase flow: test payments, simulated registration and refunds. No real money moves and no real domain is registered."
    : purchaseMode === "live" ? "Find an available address, review its price and registrant details, then pay securely through Stripe."
    : paymentTest ? "Search a domain, review its quote, then test successful or declined payments in Stripe Checkout. No real money moves and no real domain is registered."
    : "Check domain availability and registration and renewal prices. Domain purchasing is not available yet.";

  return (
    <div className={`es-page dm-page${panel.open && ((panel.mode !== "details" && panel.mode !== "change") || active) ? " is-open" : ""}`}>
      <div className="es-main">
        <header className="dm-head">
          <h1>Domains</h1><p>Manage storefront addresses across your workspace.</p>
          <div className="dm-head-actions">
            {purchasePreview && <button type="button" className="button secondary" onClick={() => show("buy")}><SquarePlus size={18} aria-hidden="true" />Buy a domain</button>}
            <button type="button" className="button primary" onClick={() => show("connect")}><LinkIcon size={18} aria-hidden="true" />Connect domain</button>
          </div>
        </header>
        {!ready && connectionNotice && <p className="es-banner" role="status"><Info size={18} aria-hidden="true" />{connectionNotice}</p>}
        {notice && <div className="dm-notice">{notice}</div>}
        <ExpiringDomains domains={owned} now={now} closed={renewalsClosed} onRenew={setRenewing} />
        {alerts.length > 0 && <p className="es-banner" role="status"><Info size={18} aria-hidden="true" /><span>{alerts.length === 1 ? <><strong>{alerts[0].name}</strong>: {alerts[0].channels.map((c) => c.name).join(", ")} {alerts[0].channels.length === 1 ? "needs" : "need"} attention. </> : <>{alerts.length} stores have connections that need attention. </>}<Link href={alerts.length === 1 ? `/admin/channels?store=${encodeURIComponent(alerts[0].id)}` : "/admin/channels?setup=attention"}>Open Channels</Link></span></p>}

        <div className="es-tabs" role="group" aria-label="Show domains">
          {TABS.map((t) => <button key={t.key} type="button" className={`is-${t.key}`} aria-pressed={tab === t.key} onClick={() => { setTab(t.key); setWantedPage(1); }}>{t.label}<span>{counts[t.key]}</span></button>)}
        </div>
        <div className="es-filters">
          <label className="es-search"><Search size={18} aria-hidden="true" /><input type="search" value={text} onChange={(e) => filter(setText)(e.target.value)} placeholder="Search domains or stores" aria-label="Search domains or stores" /></label>
          <Filter label="Store" value={stores.some((s) => s.value === store) ? store : "all"} items={stores} onChange={filter(setStore)} />
          <Filter label="Status" value={status} items={STATUSES} onChange={filter(setStatus)} />
        </div>

        <div className="es-card">
          {shown.length ? <table className="es-table">
            <thead><tr><th scope="col">Domain</th><th scope="col">Assigned to</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
            <tbody>{shown.map((domain) => {
              const stage = domainStage(domain), target = find(domain);
              return (
                <tr key={domain.id} className={panel.open && (panel.mode === "details" || panel.mode === "change") && panel.id === domain.id ? "is-selected" : undefined}>
                  <th scope="row"><span className="dm-domain"><Globe size={24} strokeWidth={1.6} aria-hidden="true" /><span><strong><Breakable text={domain.hostname} /></strong>{roleOf(domain) === "previous" ? <small className="dm-tag">Old domain</small> : roleOf(domain) === "next" ? <small className="dm-tag">New domain</small> : stage === "connected" && <small className="dm-tag">{domain.bought ? "Bought through PodStore" : "External registrar"}</small>}</span></span></th>
                  <td className="dm-target"><strong>{target?.name ?? "Removed store"}</strong><small>{targetPart(target)}</small></td>
                  <td className="dm-state"><DomainStatus stage={stage} /></td>
                  <td className="es-action"><button type="button" className={`button ${stage === "dns" || stage === "ready" || stage === "broken" ? "primary" : "secondary"}`} onClick={() => show("details", domain.id)} aria-label={`${ACTIONS[stage]}: ${domain.hostname}`}>{ACTIONS[stage]}<ChevronRight size={16} aria-hidden="true" /></button></td>
                </tr>
              );
            })}</tbody>
          </table> : domains.length ? <div className="es-none"><strong>{tab === "attention" && !counts.attention ? "Nothing needs attention" : tab === "connected" && !connected ? "No domains are connected yet" : "No domains match"}</strong><p>{tab === "all" || counts[tab] ? "Try a different name, or clear the filters." : tab === "attention" ? "Every domain is connected." : "A domain moves here once its DNS and HTTPS are working."}</p><button type="button" className="button secondary" onClick={clear}>Show all domains</button></div>
            : <div className="es-none"><strong>No custom domains yet</strong><p>Your stores keep working on their PodStore links. Connect a domain you own to give one its own address.</p><button type="button" className="button secondary" onClick={() => show("connect")}>Connect domain</button></div>}
          {domains.length > 0 && <footer className="dm-foot">
            <span>{rows.length} {rows.length === 1 ? "domain" : "domains"}</span>
            <div><span aria-hidden="true">Rows per page</span><Filter label="Rows per page" value={String(size)} items={SIZES} onChange={(v) => { setSize(Number(v)); setWantedPage(1); }} />
              {pages > 1 && <nav aria-label="Pages">
                <button type="button" className="es-icon-button" disabled={page <= 1} onClick={() => setWantedPage(page - 1)} aria-label="Previous page"><ChevronLeft size={18} aria-hidden="true" /></button>
                <span aria-current="page">{page} of {pages}</span>
                <button type="button" className="es-icon-button" disabled={page >= pages} onClick={() => setWantedPage(page + 1)} aria-label="Next page"><ChevronRight size={18} aria-hidden="true" /></button>
              </nav>}
            </div>
          </footer>}
        </div>

        <DomainPurchases purchases={purchases} onRetry={(purchase) => purchase.renewal ? setRenewing(purchase.domain) : tryAgain(purchase.domain)} />

        {bare.length > 0 && <p className="dm-bare"><Store size={21} strokeWidth={1.7} aria-hidden="true" /><button type="button" onClick={() => { setChosen(bare[0].id); show("connect"); }}>{bare.length} {bare.length === 1 ? "store" : "stores"} without a custom domain</button><Link href={kind === "site" ? "/admin/site" : "/admin/stores"}>View stores<ExternalLink size={17} aria-hidden="true" /></Link></p>}
        <p className="dm-need"><button type="button" onClick={() => show("help")}><CircleHelp size={20} strokeWidth={1.8} aria-hidden="true" />Need help connecting a domain?</button></p>
      </div>

      {renewing && <DomainRenewalDialog key={renewing} hostname={renewing} sandbox={purchaseMode === "sandbox"} onClose={() => setRenewing(null)} />}
      <div className="es-dock" ref={setDock}>
        <DomainPanel mode={panel.mode} open={panel.open} docked={docked} container={dock} onClose={close} domain={active} target={active ? find(active) : undefined} family={family} alert={active ? alerts.find((a) => a.id === (active.product_id ?? active.storefront_id)) : undefined} now={now} busy={busy} ready={ready} term={term && { domain: term, closed: renewalsClosed, onRenew: setRenewing }}
          onCheck={() => { if (active) check(active); }} onRemove={() => { setError(""); setRemoving(true); }} error={review || removing || switching?.open ? "" : error} onChange={startChange} onSwitch={askSwitch} onOpen={(domain) => show("details", domain.id)}
          change={{ hostname: newHost, onHostname: setNewHost, notice: ready ? null : connectionNotice ?? "Domain connections need service configuration before a domain can be added.", effects, onRetry: () => { if (active) void loadEffects(active.id); }, onSubmit: change }} onConnectInstead={() => show("connect")}
          connect={{ free, targetId, onTarget: setChosen, hostname, onHostname: setHostname, notice: ready ? null : connectionNotice ?? "Domain connections need service configuration before a domain can be added.", onSubmit: connect }}
          buy={{ text: search, onText: (value) => { setSearch(value); setQuote(null); }, intro,
            onSearch: () => searchFor(search), closed: salesClosed ? DOMAIN_SALES_CLOSED : null,
            result: <>
              {quote && <DomainSearchResult quote={quote} pending={!!busy} purchaseLabel={purchaseMode === "live" ? "Review domain purchase" : "Review and test payment"}
                onPreview={purchaseMode || paymentTest ? () => { setError(""); setRequestId(crypto.randomUUID()); setReview(true); } : undefined} />}
              {paymentTest && <details className="domain-test-cards"><summary>Test a successful or declined payment</summary>
                <p>Use these cards in Stripe Checkout with any future expiry and any three-digit CVC.</p>
                <dl><div><dt>Successful payment</dt><dd><code>4242 4242 4242 4242</code></dd></div><div><dt>Card declined</dt><dd><code>4000 0000 0000 0002</code></dd></div></dl>
                <p>Do not enter a real card. A declined payment can be retried in the same Checkout session.</p></details>}
            </> }}>
          {purchaseMode && !salesClosed && quoted && quote && review && <DomainRegistrationDialog key={requestId} requestId={requestId} quote={quote} targets={free}
            target={free.find((t) => t.id === chosen)?.id ?? (free.length === 1 ? free[0].id : "")} sandbox={purchaseMode === "sandbox"} open={review} onOpenChange={setReview} />}
          {!purchaseMode && paymentTest && quoted && quote && <DomainPurchaseDialog quote={quote} open={review} onOpenChange={setReview} pending={!!busy} error={error} paymentTest={paymentTest} onConfirm={() => void testPayment()} />}
          <AlertDialog open={removing && !!active} onOpenChange={(open) => { if (!open && !busy) setRemoving(false); }}>
            <AlertDialogContent className="dm-remove">
              <AlertDialogHeader>
                <AlertDialogTitle>{active && roleOf(active) === "next" ? `Stop changing to ${active.hostname}?` : `Remove ${active?.hostname}?`}</AlertDialogTitle>
                <AlertDialogDescription>{active && roleOf(active) === "next" ? "Your store stays where it is now." : active && roleOf(active) === "previous" ? "Links you've shared on this domain will stop working." : "The store will use its PodStore address again, and links on this domain will stop working. To keep them, choose Use the PodStore address instead."} Domain registration and DNS records remain with your provider.{active?.sender && ` Marketing emails from ${active.sender.address} will pause until you move the sender.`}</AlertDialogDescription>
              </AlertDialogHeader>
              {error && <p className="form-error" role="alert">{error}</p>}
              <AlertDialogFooter>
                <AlertDialogCancel className="button secondary" disabled={!!busy}>{active && roleOf(active) === "next" ? "Keep going" : "Keep domain"}</AlertDialogCancel>
                <AlertDialogAction className="button danger" disabled={!!busy} onClick={() => {
                  if (active) void run("remove", { action: "remove", id: active.id }, () => { setRemoving(false); close(); setGone((all) => [...all, active.id]); toast.success(roleOf(active) === "next" ? "Change cancelled" : "Domain removed"); });
                }}>{busy === "remove" ? "Removing…" : active && roleOf(active) === "next" ? "Cancel change" : "Remove connection"}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <AlertDialog open={!!switching?.open && !!moving} onOpenChange={(open) => { if (!open && !busy) setSwitching((s) => s && { ...s, open: false }); }}>
            <AlertDialogContent className="dm-remove dm-switch">
              <AlertDialogHeader>
                <AlertDialogTitle>{switching?.to === "podstore" ? "Move your store to its PodStore address?" : `Move your store to ${moving?.hostname}?`}</AlertDialogTitle>
                <AlertDialogDescription>{switching?.to === "podstore" ? "It happens in one step, and you can come back to your own domain at any time." : "It happens in one step, so your store is never offline. You can switch back at any time."}</AlertDialogDescription>
              </AlertDialogHeader>
              <DomainEffects state={effects} onRetry={() => { if (moving) void loadEffects(moving.id); }} />
              {effects && "list" in effects && switchingFrom && <p className="es-callout is-info"><span><strong>Keep {switchingFrom} registered</strong>Leave it pointed at PodStore too. Its old pages and links only keep working while it is.</span></p>}
              {error && <p className="form-error" role="alert">{error}</p>}
              <AlertDialogFooter>
                <AlertDialogCancel className="button secondary" disabled={!!busy}>Not now</AlertDialogCancel>
                <AlertDialogAction className="button primary" disabled={!!busy || !effects || "error" in effects} onClick={doSwitch}>{busy === "switch" ? "Switching…" : "Switch now"}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </DomainPanel>
      </div>
    </div>
  );
}
