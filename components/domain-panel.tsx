"use client";
import { useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { toast } from "sonner";
import { ArrowLeftRight, Check, ChevronDown, ChevronRight, CircleCheck, Clock, Copy, CornerUpRight, Ellipsis, ExternalLink, Layers, LoaderCircle, Mail, Pencil, RefreshCw, Search, Store, Trash2, Undo2, X } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CopyValue } from "@/components/email-sender-panel";
import { DomainTerm } from "@/components/domain-renewals";
import { DomainEffects, type EffectsState } from "@/components/domain-effects";
import { OWN_SHOP } from "@/lib/email-automations-shared";
import type { ChannelAlert } from "@/lib/ads-tracking";
import type { DomainQuote, DomainRow, DomainStage, DomainTarget } from "@/lib/domain-types";
import { domainStage, STAGE_LABELS, stageAdvice } from "@/lib/domain-stage";

export type DomainPanelMode = "details" | "connect" | "change" | "buy" | "help";
export { domainStage, STAGE_LABELS };
/** A store's other domains, beside the one that's open. */
export type DomainFamily = { primary: DomainRow | null; next: DomainRow | null; previous: DomainRow[] };
export const targetPart = (target?: DomainTarget) => (!target ? "No longer in your workspace" : target.kind === "site" ? "Entire storefront" : target.kind === "physical" ? "Single-product store" : "Product page");
const usd = (amount: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount);
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

function when(checkedAt: string | null, now: number) {
  if (!checkedAt) return "Not checked yet";
  const minutes = Math.floor((now - Date.parse(checkedAt)) / 60_000), hours = Math.floor(minutes / 60);
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;
  return `Last checked: ${minutes < 1 ? "Just now" : minutes < 60 ? plural(minutes, "minute") : hours < 24 ? plural(hours, "hour") : day.format(new Date(checkedAt))}`;
}
const editHref = (target: DomainTarget) => (target.kind === "site" ? `/admin/site/${target.id.slice("storefront:".length)}` : `/admin/products/${target.id}`);

export function DomainStatus({ stage }: { stage: DomainStage }) {
  return <span className={`dm-status is-${stage}`}><i aria-hidden="true" />{STAGE_LABELS[stage]}</span>;
}

const real = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;
export const canPreview = (quote: DomainQuote | null) => quote?.available === true && real(quote.price) && real(quote.renewalPrice) && real(quote.years) && Number.isInteger(quote.years) && quote.years <= 10;

export function DomainSearchResult({ quote, pending, onPreview, purchaseLabel = "Review and test payment" }: {
  quote: DomainQuote; pending: boolean; onPreview?: () => void; purchaseLabel?: string;
}) {
  return (
    <div className="dm-quote" aria-live="polite">
      <strong>{quote.domain}</strong>
      {quote.available === true ? <>
        <span className="dm-available"><Check size={15} aria-hidden="true" />Available{quote.premium ? " · Premium domain" : ""}</span>
        {canPreview(quote) ? <>
          <div className="dm-price">{usd(quote.price!)} <span>for {quote.years} {quote.years === 1 ? "year" : "years"}</span></div>
          <p>Renewal: {usd(quote.renewalPrice!)} for the quoted term. Prices and availability can change.</p>
          {onPreview ? <button type="button" className="button primary" disabled={pending} onClick={onPreview}>{purchaseLabel}</button>
            : <p>Domain purchasing is not available yet. To use this address now, register it with a registrar, then choose Connect domain.</p>}
        </> : <p>This domain is available, but pricing could not be loaded. Search again to get a current quote.</p>}
      </> : <p>{quote.available === false ? "This domain is currently unavailable through our domain provider." : "We couldn't verify availability right now. Please search again; this doesn't mean the domain is taken."}</p>}
    </div>
  );
}

function Health({ label, good, value }: { label: string; good: boolean; value: string }) {
  return <li className={good ? "is-good" : undefined}><span aria-hidden="true">{good ? <Check size={13} strokeWidth={3} /> : <Clock size={13} />}</span>{label}<em>{value}</em></li>;
}

function Details({ domain, target, family, alert, now, busy, ready, term, onCheck, onChange, onSwitch, onOpen }: {
  /** Its registration, when it was bought here. */ term?: Omit<Parameters<typeof DomainTerm>[0], "now">;
  alert?: ChannelAlert; domain: DomainRow; target?: DomainTarget; family: DomainFamily; now: number; busy: boolean; ready: boolean;
  onCheck: () => void; onChange: () => void; onSwitch: (to: "domain" | "podstore") => void; onOpen: (domain: DomainRow) => void;
}) {
  const id = useId(), stage = domainStage(domain), works = domain.status === "active", published = target?.status === "published";
  const role = domain.role ?? "primary", { primary, next, previous } = family, advice = stageAdvice(domain);
  const [records, setRecords] = useState(!works);
  const shop = domain.storefront_id ?? OWN_SHOP, senderHref = `/admin/email-sender?shop=${shop}`;
  // The store has moved and its emails haven't.
  const behind = role === "primary" && works ? previous.find((row) => row.sender)?.sender : null;
  const note = stage === "connected" ? (published ? "Storefront is reachable" : "Publish the store to open it here") : stage === "verifying" ? "HTTPS is being set up"
    : stage === "ready" ? "Verified and secure" : stage === "redirect" ? `Opens ${primary?.hostname ?? "the PodStore address"}` : stage === "broken" ? "It worked before" : "Add the DNS records below";
  const check = <button type="button" className="button primary dm-open" disabled={busy || !ready} onClick={onCheck}><RefreshCw className={busy ? "spin" : undefined} size={16} aria-hidden="true" />{busy ? "Checking…" : "Check connection"}</button>;
  return (
    <div className="dm-details">
      <section className="dm-identity">
        <h3>{domain.hostname}</h3>
        <span className="dm-tag">{domain.bought ? "Bought through PodStore" : "External registrar"}</span>
        <div><DomainStatus stage={stage} /><small>{note}</small></div>
        {stage === "broken" && advice && <p className="es-callout is-warning" role="status"><span><strong>{advice.wrong}</strong>{advice.next}{role === "primary" && " Until then, your store opens on its PodStore address."}</span></p>}
        {role === "next" && <p className="es-callout is-info" role="status"><span><strong>{stage === "ready" ? `Ready to replace ${primary?.hostname ?? "your current address"}` : `This will replace ${primary?.hostname ?? "your current address"}`}</strong>{stage === "ready" ? "Nothing has changed for shoppers yet. Your store moves when you switch." : "Your store stays where it is until this domain is verified, secure, and you switch."}</span></p>}
        {role === "previous" && <p className="es-callout is-info" role="status"><span><strong>Old links keep working</strong>Every page and link here opens the same page at {primary?.hostname ?? "your store’s PodStore address"}. Keep this domain registered and pointed at PodStore, or those links stop.</span></p>}
      </section>
      <section className="dm-assigned">
        <h4>Assigned to</h4>
        <div><span aria-hidden="true"><Store size={24} strokeWidth={1.7} /></span><p><strong>{target?.name ?? "Removed store"}</strong><small>{targetPart(target)}</small></p></div>
      </section>
      {term && <DomainTerm {...term} now={now} />}
      <section className="dm-health">
        <h4>Connection health</h4>
        <ul><Health label="DNS" good={works || domain.dns} value={works || domain.dns ? "Connected" : stage === "broken" ? "Not pointing here" : "Waiting for records"} /><Health label="HTTPS" good={works} value={works ? "Active" : "Waiting"} /></ul>
        {stage === "ready" ? <button type="button" className="button primary dm-open" disabled={busy || !ready} onClick={() => onSwitch("domain")}><ArrowLeftRight size={17} aria-hidden="true" />Switch to this domain</button>
          : stage === "broken" && role === "primary" ? <div className="dm-pair">{check}
            {next ? <button type="button" className="button secondary dm-open" onClick={() => onOpen(next)}><ArrowLeftRight size={16} aria-hidden="true" />View change</button>
              : <button type="button" className="button secondary dm-open" disabled={busy || !ready} onClick={onChange}><ArrowLeftRight size={16} aria-hidden="true" />Change domain</button>}
          </div>
          : !works ? check
          : role === "previous" ? <button type="button" className="button secondary dm-open" disabled={busy || !ready} onClick={() => onSwitch("domain")}><Undo2 size={17} aria-hidden="true" />Use this domain again</button>
          : <div className="dm-pair">
            <a className="button secondary dm-open" href={`https://${domain.hostname}`} target="_blank" rel="noopener noreferrer"><ExternalLink size={16} aria-hidden="true" />Open storefront</a>
            {next ? <button type="button" className="button secondary dm-open" onClick={() => onOpen(next)}><ArrowLeftRight size={16} aria-hidden="true" />View change</button>
              : <button type="button" className="button secondary dm-open" disabled={busy || !ready} onClick={onChange}><ArrowLeftRight size={16} aria-hidden="true" />Change domain</button>}
          </div>}
      </section>
      {role === "primary" && (next || previous.length > 0) && <section className="dm-others">
        <h4>{next ? "Other domains" : "Old domains"}</h4>
        <ul>{[...(next ? [next] : []), ...previous].map((row) => <li key={row.id}><button type="button" className="dm-line" onClick={() => onOpen(row)}>{row === next ? <ArrowLeftRight size={19} strokeWidth={1.7} aria-hidden="true" /> : <CornerUpRight size={19} strokeWidth={1.7} aria-hidden="true" />}<span><strong>{row.hostname}</strong><small>{row === next ? "Replaces this domain when you switch" : "Its links open this domain"}</small></span><DomainStatus stage={domainStage(row)} /></button></li>)}</ul>
        {previous.length > 0 && <p>Keep old domains registered and pointed at PodStore, so their links keep working.</p>}
      </section>}
      {(alert || behind) && role === "primary" && <section className="dm-channels">
        <h4>Left to finish</h4>
        <ul>
          {alert?.channels.map((c) => <li key={c.name}><span><strong>{c.name}</strong>{c.next}</span></li>)}
          {behind && <li><span><strong>Email sender</strong>{behind.moving ? `Still sends from ${behind.address} while ${behind.moving} is verified.` : `Still sends from ${behind.address}. Move it when you're ready.`}</span></li>}
        </ul>
        <div>
          {alert && <Link href={`/admin/channels?store=${encodeURIComponent(alert.id)}`}>Open Channels<ChevronRight size={16} aria-hidden="true" /></Link>}
          {behind && <Link href={senderHref}>Open Email senders<ChevronRight size={16} aria-hidden="true" /></Link>}
        </div>
      </section>}
      <section className="dm-records">
        <button type="button" className="dm-line" aria-expanded={records} aria-controls={`${id}-records`} onClick={() => setRecords(!records)}><Layers size={21} strokeWidth={1.7} aria-hidden="true" /><strong>DNS records</strong><ChevronDown size={18} aria-hidden="true" /></button>
        <div id={`${id}-records`} hidden={!records}>
          {domain.verification.length ? <>
            <p>{works ? "These keep your domain connected. Leave them in place where you manage your domain." : "Add these where you manage your domain, then check the connection. Keep your email and other existing records. HTTPS can take a little longer after DNS is ready."}</p>
            <ul className="es-records">{domain.verification.map((record, i) => (
              <li key={i}><div className="es-record-head"><strong>{record.type}</strong></div>
                <dl><dt>Name</dt><dd><CopyValue value={record.name} label={`${record.type} name`} /></dd><dt>Value</dt><dd><CopyValue value={record.value} label={`${record.type} value`} /></dd></dl></li>))}</ul>
          </> : <p>Check the connection to load the DNS records. If the domain wasn&apos;t added successfully, remove it and try again.</p>}
        </div>
      </section>
      <Link className="dm-line" href={senderHref}><Mail size={21} strokeWidth={1.7} aria-hidden="true" /><span><strong>Email sending</strong><small>Manage email sender</small></span><ChevronRight size={18} aria-hidden="true" /></Link>
      <div className="dm-checked"><CircleCheck size={18} strokeWidth={1.7} aria-hidden="true" /><span role="status">{when(domain.checked_at, now)}</span><button type="button" disabled={busy || !ready} onClick={onCheck}>{busy ? "Checking…" : "Check again"}</button></div>
    </div>
  );
}

function Connect({ id, free, targetId, onTarget, hostname, onHostname, notice, onSubmit }: {
  id: string; free: DomainTarget[]; targetId: string; onTarget: (id: string) => void; hostname: string; onHostname: (value: string) => void; notice: string | null; onSubmit: () => void;
}) {
  const items = free.map((t) => ({ value: t.id, label: `${t.name}${t.kind === "site" ? "" : ` · ${targetPart(t)}`}${t.status === "draft" ? " · Draft" : ""}` }));
  return (
    <form id={id} className="es-form" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
      {notice && <p className="es-callout is-warning" role="status"><span>{notice}</span></p>}
      {!free.length ? <p className="es-callout is-warning" role="status"><span>Every store already has a domain. To use a different one, open that store&apos;s domain and choose Change domain.</span></p> : <>
        <div className="es-field">
          <label htmlFor={`${id}-store`}>Store</label>
          <Select items={items} value={targetId} onValueChange={(v) => { if (v) onTarget(String(v)); }}>
            <SelectTrigger id={`${id}-store`} className="es-select"><SelectValue /></SelectTrigger>
            <SelectContent>{items.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="es-field">
          <label htmlFor={`${id}-host`}>Domain name</label>
          <input id={`${id}-host`} value={hostname} onChange={(e) => onHostname(e.target.value)} placeholder="shop.mybrand.com" aria-describedby={`${id}-help`} autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={253} required />
          <small id={`${id}-help`}>A domain you already own. It stays with your current registrar, and we show you the DNS records to add next.</small>
        </div>
        <p className="dm-hint">Each store uses one domain, and you can change it later. Draft stores stay private until you publish them.</p>
      </>}
    </form>
  );
}

/** The first half of a change: which domain comes next, and what moving there affects. Nothing moves yet. */
function Change({ id, current, hostname, onHostname, notice, effects, onRetry, onSubmit }: {
  id: string; current: DomainRow; hostname: string; onHostname: (value: string) => void; notice: string | null; effects: EffectsState; onRetry: () => void; onSubmit: () => void;
}) {
  return (
    <form id={id} className="es-form" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
      {notice && <p className="es-callout is-warning" role="status"><span>{notice}</span></p>}
      <div className="es-field">
        <label htmlFor={`${id}-host`}>New domain</label>
        <input id={`${id}-host`} value={hostname} onChange={(e) => onHostname(e.target.value)} placeholder="shop.mybrand.com" aria-describedby={`${id}-help`} autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={253} required />
        <small id={`${id}-help`}>Your store stays on {current.hostname} until the new domain is verified and secure and you press Switch.</small>
      </div>
      <DomainEffects state={effects} onRetry={onRetry} />
      <p className="es-callout is-info"><span><strong>Keep {current.hostname}</strong>After you switch, its pages and links open the same page on the new domain. That lasts as long as it stays registered and pointed at PodStore.</span></p>
    </form>
  );
}

function Help() {
  return (
    <div className="dm-help">
      <ol>
        <li><strong>Choose the store and enter your domain</strong><p>Use a domain you own, such as mybrand.com, or a part of one, such as shop.mybrand.com.</p></li>
        <li><strong>Copy the DNS records</strong><p>Add them where you manage your domain, usually the company you bought it from. Look for a page called DNS or Name servers. Leave your other records alone so your email keeps working.</p></li>
        <li><strong>Check the connection</strong><p>New records often work within minutes but can take up to a day or two. HTTPS, the padlock in the browser, follows on its own.</p></li>
      </ol>
      <p className="dm-hint">Until the domain is connected, your store keeps working on its PodStore link.</p>
    </div>
  );
}

const TITLES: Record<DomainPanelMode, string> = { details: "Domain details", connect: "Connect domain", change: "Change domain", buy: "Buy a domain", help: "Connecting a domain" };

/** Beside the list on a wide screen, over it on a small one. Dialogs opened from it are passed as children, so they stack on top. */
export function DomainPanel({ mode, open, docked, container, onClose, domain, target, family, alert, now, busy, ready, term, onCheck, onRemove, onChange, onSwitch, onOpen, connect, change, buy, error, onConnectInstead, children }: {
  term?: Parameters<typeof Details>[0]["term"];
  mode: DomainPanelMode; open: boolean; docked: boolean; container: HTMLDivElement | null; onClose: () => void;
  domain: DomainRow | null; target?: DomainTarget; family: DomainFamily; alert?: ChannelAlert; now: number; busy: string | null; ready: boolean; onCheck: () => void; onRemove: () => void;
  onChange: () => void; onSwitch: (to: "domain" | "podstore") => void; onOpen: (domain: DomainRow) => void;
  change: Omit<Parameters<typeof Change>[0], "id" | "current">;
  connect: Omit<Parameters<typeof Connect>[0], "id">; error: string; onConnectInstead: () => void; children?: ReactNode;
  buy: { text: string; onText: (value: string) => void; onSearch: () => void; intro: string; /** Why domains can't be bought right now. */ closed?: string | null; result: ReactNode };
}) {
  const id = useId(), popup = useRef<HTMLDivElement>(null);
  const shown = open && ((mode !== "details" && mode !== "change") || !!domain);
  const role = domain?.role ?? "primary";
  return (
    <DialogPrimitive.Root open={shown} onOpenChange={(next) => { if (!next) onClose(); }} modal={!docked} disablePointerDismissal={docked}>
      {/* The element, not a ref: a panel open on arrival mounts before the ref is set and would land in <body>. Null makes it wait. */}
      <DialogPrimitive.Portal container={container} className="es-portal">
        {!docked && <DialogPrimitive.Backdrop className="es-backdrop" />}
        <DialogPrimitive.Popup ref={popup} className="es-panel dm-panel" initialFocus={popup}>
          <header className="dm-panel-head">
            <DialogPrimitive.Title className="dm-panel-title">{TITLES[mode]}</DialogPrimitive.Title>
            <DialogPrimitive.Close className="es-icon-button" aria-label="Close"><X size={20} aria-hidden="true" /></DialogPrimitive.Close>
          </header>
          <div className="es-panel-body">
            {mode === "details" && domain && <Details key={`${domain.id}-${domain.status}-${role}`} domain={domain} target={target} family={family} alert={alert} now={now} busy={busy === domain.id} ready={ready} term={term} onCheck={onCheck} onChange={onChange} onSwitch={onSwitch} onOpen={onOpen} />}
            {mode === "change" && domain && <Change id={`${id}-change`} current={domain} {...change} />}
            {mode === "connect" && <Connect id={`${id}-connect`} {...connect} />}
            {mode === "help" && <Help />}
            {mode === "buy" && buy.closed && <div className="es-form">
              <p className="es-callout is-info" role="status"><span>{buy.closed}.</span></p>
              <button type="button" className="button primary" onClick={onConnectInstead}>Connect a domain</button>
            </div>}
            {mode === "buy" && !buy.closed && <div className="es-form">
              <p className="dm-intro">{buy.intro}</p>
              <form className="es-field" onSubmit={(e) => { e.preventDefault(); buy.onSearch(); }}>
                <label htmlFor={`${id}-search`}>Domain to search</label>
                <div className="dm-search-row">
                  <input id={`${id}-search`} value={buy.text} onChange={(e) => buy.onText(e.target.value)} placeholder="mynewbrand.com" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={253} required />
                  <button type="submit" className="button primary" disabled={!!busy || !buy.text.trim()} aria-busy={busy === "search"} aria-label={busy === "search" ? "Searching domains" : "Search domains"}>{busy === "search" ? <LoaderCircle className="spin" size={17} aria-hidden="true" /> : <Search size={17} aria-hidden="true" />}</button>
                </div>
              </form>
              {buy.result}
            </div>}
          </div>
          <footer className="dm-panel-foot">
            {error && <p className="form-error" role="alert">{error}</p>}
            {mode === "details" && domain ? <DropdownMenu modal={false}>
              <DropdownMenuTrigger className="button secondary"><Ellipsis size={18} aria-hidden="true" />More actions<ChevronDown size={16} aria-hidden="true" /></DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="es-menu">
                <DropdownMenuItem onClick={() => { void navigator.clipboard.writeText(domain.hostname).then(() => toast.success("Domain copied"), () => toast.error("Copying didn't work.")); }}><Copy aria-hidden="true" />Copy domain</DropdownMenuItem>
                {target && <DropdownMenuItem render={<Link href={editHref(target)} />}><Pencil aria-hidden="true" />{target.kind === "site" ? "Edit storefront" : "Edit store"}</DropdownMenuItem>}
                {role === "primary" && domain.status === "active" && <DropdownMenuItem disabled={!!busy || !ready} onClick={() => onSwitch("podstore")}><Undo2 aria-hidden="true" />Use the PodStore address</DropdownMenuItem>}
                <DropdownMenuItem variant="destructive" disabled={!!busy || !ready} onClick={onRemove}><Trash2 aria-hidden="true" />{role === "next" ? "Cancel this change" : "Remove domain"}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu> : <span />}
            {mode === "connect" ? <div><button type="button" className="button secondary" disabled={busy === "connect"} onClick={onClose}>Cancel</button><button type="submit" form={`${id}-connect`} className="button primary" disabled={!!busy || !ready || !connect.targetId || !connect.hostname.trim()}>{busy === "connect" && <LoaderCircle className="spin" size={15} aria-hidden="true" />}{busy === "connect" ? "Connecting…" : "Connect domain"}</button></div>
              : mode === "change" ? <div><button type="button" className="button secondary" disabled={busy === "change"} onClick={() => domain && onOpen(domain)}>Cancel</button><button type="submit" form={`${id}-change`} className="button primary" disabled={!!busy || !ready || !change.hostname.trim() || !change.effects || "error" in change.effects}>{busy === "change" && <LoaderCircle className="spin" size={15} aria-hidden="true" />}{busy === "change" ? "Adding…" : "Add new domain"}</button></div>
              : mode === "help" ? <div><button type="button" className="button secondary" onClick={onClose}>Close</button><button type="button" className="button primary" onClick={onConnectInstead}>Connect domain</button></div>
              : <button type="button" className="button secondary" onClick={onClose}>Close</button>}
          </footer>
          {children}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
