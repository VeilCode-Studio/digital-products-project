"use client";
import { useId, useRef, useState } from "react";
import Link from "next/link";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { toast } from "sonner";
import { Check, ChevronDown, CircleCheck, Copy, LoaderCircle, Mail, RefreshCw, X } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PAUSE_TEXT } from "@/lib/email-automations-shared";
import type { DomainChoice, SenderView } from "@/lib/email-senders";

export type SenderShopView = {
  id: string; name: string; note?: string; sender: SenderView | null; domains: DomainChoice[];
  /** A domain that was added but isn't connected yet. */
  pendingDomain: string | null; defaults: { fromName: string; replyTo: string };
};
export type SenderForm = { domainId: string; fromName: string; fromLocal: string; replyTo: string; postalAddress: string };
export type PanelStep = 1 | 2;

export function senderForm(shop: SenderShopView): SenderForm {
  const { sender, domains, defaults } = shop;
  return {
    domainId: (domains.find((d) => d.id === (sender?.moving?.domain_id ?? sender?.domain_id)) ?? domains[0])?.id ?? "", fromName: sender?.from_name ?? defaults.fromName,
    fromLocal: sender?.from_local ?? "hello", replyTo: sender?.reply_to ?? defaults.replyTo, postalAddress: sender?.postal_address ?? "",
  };
}

/** The store's own address, when it has moved and this sender hasn't: where the emails could move to. */
export const newHome = (shop: Pick<SenderShopView, "sender" | "domains">) => {
  const at = shop.domains.find((d) => d.id === shop.sender?.domain_id), now = shop.domains.find((d) => d.role === "primary");
  return shop.sender && !shop.sender.moving && at?.role === "previous" && now ? now : null;
};

export function CopyValue({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="es-copy">
      <code>{value}</code>
      <button type="button" className="es-icon-button" aria-label={`Copy ${label}`} onClick={async () => {
        try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1600); }
        catch { toast.error("Copying didn't work. Select the text instead."); }
      }}>{copied ? <Check size={15} /> : <Copy size={15} />}</button>
    </span>
  );
}

function Identity({ name, address }: { name: string; address: string }) {
  return <div className="es-identity"><span aria-hidden="true"><Mail size={18} /></span><div><strong>{name}</strong><small>{address}</small></div></div>;
}

function Details({ id, shop, form, onChange, onSubmit, postalOpen, onPostalOpen }: {
  id: string; shop: SenderShopView; form: SenderForm; onChange: (patch: Partial<SenderForm>) => void; onSubmit: () => void;
  postalOpen: boolean; onPostalOpen: (open: boolean) => void;
}) {
  const sending = shop.domains.find((d) => d.id === form.domainId)?.sending ?? "";
  const items = shop.domains.map((d) => ({ value: d.id, label: d.role === "previous" ? `${d.hostname} (old domain)` : d.hostname }));
  const home = newHome(shop), moves = shop.sender?.status === "verified" && !!sending && sending !== shop.sender.domain;
  return (
    <form id={id} className="es-form" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
      {shop.sender?.pause_reason === "domain_removed" && <p className="es-callout is-warning" role="status"><span>{PAUSE_TEXT.domain_removed}</span></p>}
      {moves ? <p className="es-callout is-info" role="status"><span><strong>Your emails won&apos;t stop</strong>They keep sending from {shop.sender!.address} until {sending} is verified, then change over.</span></p>
        : home && <p className="es-callout is-info" role="status"><span><strong>Your store is now at {home.hostname}</strong>Emails still send from the old domain, and can stay there for as long as you keep it. Choose the new domain to move them.</span></p>}
      <div className="es-field">
        <label htmlFor={`${id}-domain`}>Domain</label>
        <Select items={items} value={form.domainId} onValueChange={(v) => { if (v) onChange({ domainId: String(v) }); }}>
          <SelectTrigger id={`${id}-domain`} className="es-select"><SelectValue /></SelectTrigger>
          <SelectContent>{items.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="es-field">
        <label htmlFor={`${id}-name`}>Sender name</label>
        <input id={`${id}-name`} value={form.fromName} onChange={(e) => onChange({ fromName: e.target.value })} maxLength={60} required />
      </div>
      <div className="es-field">
        <label htmlFor={`${id}-local`}>Sending address</label>
        <input id={`${id}-local`} value={form.fromLocal} onChange={(e) => onChange({ fromLocal: e.target.value })} maxLength={40} spellCheck={false} autoCapitalize="none" aria-describedby={`${id}-at`} required />
        <small id={`${id}-at`}>@{sending}</small>
      </div>
      <div className="es-field">
        <label htmlFor={`${id}-reply`}>Reply to email</label>
        <input id={`${id}-reply`} type="email" value={form.replyTo} onChange={(e) => onChange({ replyTo: e.target.value })} maxLength={254} placeholder="An inbox you monitor" required />
      </div>
      <div className="es-postal">
        <button type="button" className="es-postal-toggle" aria-expanded={postalOpen} aria-controls={`${id}-postal-box`} onClick={() => onPostalOpen(!postalOpen)}>
          <ChevronDown size={16} aria-hidden="true" /><strong>Postal address</strong>
          <span className={`es-tag${form.postalAddress.trim() ? " is-done" : ""}`}>{form.postalAddress.trim() ? "Added" : "Required"}</span>
        </button>
        <div id={`${id}-postal-box`} className="es-field" hidden={!postalOpen}>
          <textarea id={`${id}-postal`} aria-label="Postal address" aria-describedby={`${id}-postal-help`} value={form.postalAddress} onChange={(e) => onChange({ postalAddress: e.target.value })} maxLength={300} rows={3} placeholder={"Street and number\nTown and postcode\nCountry"} />
          <small id={`${id}-postal-help`}>Shown at the bottom of every marketing email, which the law asks for. A PO box or registered office is fine.</small>
        </div>
      </div>
      <Identity name={form.fromName.trim() || shop.name} address={`${form.fromLocal.trim().toLowerCase() || "hello"}@${sending}`} />
    </form>
  );
}

function Verify({ sender, found }: { sender: SenderView; found: boolean[] | null }) {
  const move = sender.moving, records = move?.records ?? sender.records, added = move ? move.auto_dns : sender.auto_dns;
  const website = records.filter((r) => r.website).map((r) => r.name);
  if (sender.status === "verified" && !move) return (
    <div className="es-verify">
      <p className="es-callout is-good"><CircleCheck size={18} aria-hidden="true" /><span><strong>Your domain is verified</strong>Marketing emails for this shop come from the address below.</span></p>
      <Identity name={sender.from_name} address={sender.address} />
    </div>
  );
  return (
    <div className="es-verify">
      {move && !sender.pause_reason && <p className="es-callout is-info" role="status"><span><strong>Moving to {move.domain}</strong>Emails keep sending from {sender.address}. They change over once the new domain is verified.</span></p>}
      {sender.pause_reason && <p className="es-callout is-warning" role="status"><span>{PAUSE_TEXT[sender.pause_reason]}</span></p>}
      {sender.pause_reason !== "reputation" && records.length > 0 && <>
        <div>
          <h3>{added ? "We've added these records for you" : "Add these records where you manage your domain"}</h3>
          <p>{added ? "They usually take a few minutes to be recognised, and we keep checking." : "Add each one as it is and leave your existing records alone. We check every few minutes, so you can close this panel."}</p>
        </div>
        {!added && website.length > 0 && <p className="es-callout is-warning" role="status"><span><strong>Add the website record first</strong>{website.join(" and ")} may only be online through a catch-all record (*), which stops working for {website.length > 1 ? "them" : "it"} once the email records are added. {website.length > 1 ? "The records marked Website keep your shops" : "The record marked Website keeps your shop"} open. If your DNS already lists {website.length > 1 ? "an address" : website[0]} by name, keep that record and skip this step.</span></p>}
        <ul className="es-records">{records.map((r, i) => (
          <li key={`${r.type}-${r.name}`}>
            <div className="es-record-head"><strong>{r.type}</strong>{r.website && <span>Website</span>}{r.priority !== undefined && <span>Priority {r.priority}</span>}
              <span className={`es-tag${found?.[i] ? " is-done" : ""}`}>{found ? (found[i] ? "Found" : "Not found yet") : "Not checked"}</span></div>
            <dl><dt>Name</dt><dd><CopyValue value={r.name} label={`${r.type} name`} /></dd><dt>Value</dt><dd><CopyValue value={r.value} label={`${r.type} value`} /></dd></dl>
          </li>))}</ul>
      </>}
    </div>
  );
}

/** Sets up one shop's sending address in two steps. Beside the list on a wide screen, over it on a small one. */
export function SenderPanel({ shop, open, docked, container, step, onStep, form, onChange, onClose, onCancel, onRun, pending, error, found, serviceOn }: {
  shop: SenderShopView | null; open: boolean; docked: boolean; container: HTMLDivElement | null; step: PanelStep; onStep: (step: PanelStep) => void;
  form: SenderForm | null; onChange: (patch: Partial<SenderForm>) => void; onClose: () => void; onCancel: () => void;
  onRun: (action: "save" | "check") => void; pending: "save" | "check" | null; error: string; found: boolean[] | null; serviceOn: boolean;
}) {
  const id = useId(), popup = useRef<HTMLDivElement>(null);
  const [postal, setPostal] = useState<{ shop: string; open: boolean; missing: boolean }>({ shop: "", open: false, missing: false });
  const mine = postal.shop === shop?.id ? postal : { shop: shop?.id ?? "", open: false, missing: false };
  const sender = shop?.sender ?? null, verifying = step === 2 && !!sender;
  const save = () => {
    if (!form?.postalAddress.trim()) {
      setPostal({ ...mine, open: true, missing: true });
      requestAnimationFrame(() => document.getElementById(`${id}-form-postal`)?.focus());
      return;
    }
    onRun("save");
  };
  const problem = !verifying && mine.missing && !form?.postalAddress.trim() ? "Add your postal address to continue." : error;
  const canCheck = (sender?.status !== "verified" || !!sender.moving) && sender?.pause_reason !== "reputation";
  return (
    <DialogPrimitive.Root open={open && !!shop && !!form} onOpenChange={(next) => { if (!next) onClose(); }} modal={!docked} disablePointerDismissal={docked}>
      {/* The element, not a ref: a panel open on arrival mounts before the ref is set and would land in <body>. Null makes it wait. */}
      <DialogPrimitive.Portal container={container} className="es-portal">
        {!docked && <DialogPrimitive.Backdrop className="es-backdrop" />}
        <DialogPrimitive.Popup ref={popup} className="es-panel" initialFocus={popup}>
          {shop && form && <>
            <header className="es-panel-head">
              <div><DialogPrimitive.Title className="es-panel-title">{sender ? "Sender settings" : "Set up sender"}</DialogPrimitive.Title><DialogPrimitive.Description className="es-panel-shop">{shop.name}</DialogPrimitive.Description></div>
              <DialogPrimitive.Close className="es-icon-button" aria-label="Close"><X size={20} aria-hidden="true" /></DialogPrimitive.Close>
            </header>
            <ol className="es-steps">
              <li><button type="button" className={verifying ? "is-done" : "is-current"} aria-current={verifying ? undefined : "step"} disabled={!shop.domains.length} onClick={() => onStep(1)}><span aria-hidden="true">{verifying ? <Check size={14} /> : 1}</span>Sender details</button></li>
              <li><button type="button" className={verifying ? "is-current" : undefined} aria-current={verifying ? "step" : undefined} disabled={!sender || sender.pause_reason === "domain_removed"} onClick={() => onStep(2)}><span aria-hidden="true">2</span>Verify domain</button></li>
            </ol>
            <div className="es-panel-body">
              {verifying ? <Verify sender={sender} found={found} />
                : <Details key={shop.id} id={`${id}-form`} shop={shop} form={form} onChange={onChange} onSubmit={save} postalOpen={mine.open} onPostalOpen={(next) => setPostal({ ...mine, open: next })} />}
            </div>
            <footer className="es-panel-foot">
              {problem && <p className="form-error" role="alert">{problem}</p>}
              {verifying ? <>
                {shop.domains.length ? <button type="button" className="button secondary" disabled={!!pending} onClick={() => onStep(1)}>Edit details</button> : <Link className="button secondary" href="/admin/domains">Open Domains</Link>}
                {canCheck ? <button type="button" className="button primary" disabled={!!pending || !serviceOn} onClick={() => onRun("check")}><RefreshCw className={pending === "check" ? "spin" : undefined} size={15} aria-hidden="true" />{pending === "check" ? "Checking…" : "Check records"}</button>
                  : <button type="button" className="button primary" onClick={onClose}>Done</button>}
              </> : <>
                <button type="button" className="button secondary" disabled={!!pending} onClick={onCancel}>Cancel</button>
                <button type="submit" form={`${id}-form`} className="button primary" disabled={!!pending || !serviceOn}>{pending === "save" && <LoaderCircle className="spin" size={15} aria-hidden="true" />}{pending === "save" ? "Saving…" : "Save and continue"}</button>
              </>}
            </footer>
          </>}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
