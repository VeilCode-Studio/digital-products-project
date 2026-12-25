"use client";
import { useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Copy, Globe, LoaderCircle, Mail, RefreshCw } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PAUSE_TEXT } from "@/lib/email-automations-shared";
import type { DomainChoice, SenderView } from "@/lib/email-senders";

export type SenderShopView = { id: string; name: string; sender: SenderView | null; domains: DomainChoice[]; defaults: { fromName: string; replyTo: string } };
const STATUS = { verified: "Ready to send", pending: "Waiting for records", paused: "Paused" } as const;

async function call(body: Record<string, unknown>) {
  const response = await fetch("/api/admin/email-sender", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data as { sender: SenderView; found: boolean[] };
}

function CopyValue({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="es-copy">
      <code>{value}</code>
      <button type="button" className="sl-icon" aria-label={`Copy ${label}`} onClick={async () => {
        try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1600); }
        catch { toast.error("Copying didn't work. Select the text instead."); }
      }}>{copied ? <Check size={15} /> : <Copy size={15} />}</button>
    </span>
  );
}

function ShopSender({ shop, serviceOn }: { shop: SenderShopView; serviceOn: boolean }) {
  const router = useRouter(), id = useId();
  const [sender, setSender] = useState(shop.sender);
  const [found, setFound] = useState<boolean[] | null>(null);
  const [pending, setPending] = useState<"save" | "check" | null>(null);
  const [error, setError] = useState("");
  const current = shop.domains.find((d) => d.id === sender?.domain_id);
  const [form, setForm] = useState({
    domainId: current?.id ?? shop.domains[0]?.id ?? "", fromName: sender?.from_name ?? shop.defaults.fromName, fromLocal: sender?.from_local ?? "hello",
    replyTo: sender?.reply_to ?? shop.defaults.replyTo, postalAddress: sender?.postal_address ?? "",
  });
  const [editing, setEditing] = useState(!sender || (sender.pause_reason === "domain_removed" && shop.domains.length > 0));
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const domain = shop.domains.find((d) => d.id === form.domainId);
  const run = async (action: "save" | "check") => {
    setPending(action); setError("");
    try {
      const result = await call({ action, shop: shop.id, ...(action === "save" ? form : {}) });
      setSender(result.sender); setFound(result.found); setEditing(false);
      if (result.sender.status === "verified") toast.success("Ready to send", { description: `${shop.name} sends from ${result.sender.address}.` });
      else if (result.sender.status === "paused") toast.warning("Sending is paused");
      else toast.info(result.sender.auto_dns ? "Records added" : action === "save" ? "Saved. Now add the records" : "Not verified yet", { description: result.sender.auto_dns ? "They usually take a few minutes to be recognised. We keep checking." : "We check again on our own, so you can leave this page." });
      router.refresh();
    } catch (failure) { setError((failure as Error).message); }
    setPending(null);
  };
  const items = shop.domains.map((d) => ({ value: d.id, label: d.hostname }));

  return (
    <section className="workspace-panel form-panel es-shop" aria-labelledby={`${id}-title`}>
      <div className="es-head">
        <span className="es-icon" aria-hidden="true"><Mail size={18} /></span>
        <div><h2 id={`${id}-title`}>{shop.name}</h2><p>{sender ? sender.address : "No sending address yet"}</p></div>
        <span className={`ea-pill is-${sender?.status ?? "none"}`}>{sender ? STATUS[sender.status] : "Not set up"}</span>
      </div>

      {sender?.pause_reason && <p className="ea-note is-warning" role="status">{PAUSE_TEXT[sender.pause_reason]}</p>}

      {!shop.domains.length ? (
        <div className="es-empty">
          <Globe size={22} aria-hidden="true" />
          <div>
            <strong>This shop needs its own domain first</strong>
            <p>Marketing emails always come from the shop&apos;s own domain, so shoppers recognise the sender and one shop&apos;s emails never affect another&apos;s. Buy or connect a domain for {shop.name}, then come back here.</p>
          </div>
          <Link className="button primary" href="/admin/domains">Open Domains</Link>
        </div>
      ) : editing ? (
        <form onSubmit={(e) => { e.preventDefault(); void run("save"); }}>
          <div className="sl-grid">
            <div className="sl-field">
              <label className="sl-label" htmlFor={`${id}-domain`}>Domain</label>
              <Select items={items} value={form.domainId} onValueChange={(v) => { if (v) set({ domainId: String(v) }); }}>
                <SelectTrigger id={`${id}-domain`} className="ea-select"><SelectValue /></SelectTrigger>
                <SelectContent>{items.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
              </Select>
              <small className="sl-hint">Emails use {domain?.sending}, so your website and any mailbox on the domain stay as they are.</small>
            </div>
            <div className="sl-field">
              <label className="sl-label" htmlFor={`${id}-local`}>Sending address</label>
              <span className="es-address"><input id={`${id}-local`} value={form.fromLocal} onChange={(e) => set({ fromLocal: e.target.value })} maxLength={40} spellCheck={false} autoCapitalize="none" required /><span>@{domain?.sending}</span></span>
            </div>
            <label className="sl-field"><span className="sl-label">Sender name</span><input value={form.fromName} onChange={(e) => set({ fromName: e.target.value })} maxLength={60} required /><small className="sl-hint">What shoppers see in their inbox.</small></label>
            <label className="sl-field"><span className="sl-label">Replies go to</span><input type="email" value={form.replyTo} onChange={(e) => set({ replyTo: e.target.value })} maxLength={254} placeholder="you@example.com" required /><small className="sl-hint">An inbox you already read.</small></label>
            <label className="sl-field sl-wide"><span className="sl-label">Postal address</span><textarea className="es-postal" value={form.postalAddress} onChange={(e) => set({ postalAddress: e.target.value })} maxLength={300} rows={3} placeholder={"Street and number\nTown and postcode\nCountry"} required /><small className="sl-hint">Shown at the bottom of every marketing email, which the law asks for. A PO box or registered office is fine.</small></label>
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="campaign-actions">
            <button type="submit" className="button primary" disabled={!!pending || !serviceOn}>{pending === "save" && <LoaderCircle className="spin" size={15} />}{pending === "save" ? "Setting up…" : sender ? "Save changes" : "Set up sending"}</button>
            {sender && <button type="button" className="button secondary" disabled={!!pending} onClick={() => { setEditing(false); setError(""); }}>Cancel</button>}
          </div>
        </form>
      ) : sender && <>
        <dl className="es-details">
          <div><dt>Sender name</dt><dd>{sender.from_name}</dd></div>
          <div><dt>Replies go to</dt><dd>{sender.reply_to}</dd></div>
          <div><dt>Postal address</dt><dd>{sender.postal_address.split("\n").join(", ")}</dd></div>
        </dl>
        {sender.status !== "verified" && sender.records.length > 0 && sender.pause_reason !== "reputation" && (
          <div className="es-records">
            <h3>{sender.auto_dns ? "We've added these records for you" : "Add these records where you manage your domain"}</h3>
            <p>{sender.auto_dns ? "They usually take a few minutes to be recognised, and we keep checking." : "Add each one as it is, and leave your existing records alone: these all sit under their own names. We check every few minutes, so you can close this page."}</p>
            <div className="table-scroll"><table className="sl-table es-table">
              <thead><tr><th>Type</th><th>Name</th><th>Value</th><th>Seen</th></tr></thead>
              <tbody>{sender.records.map((r, i) => <tr key={`${r.type}-${r.name}`}>
                <td className="es-type">{r.type}{r.priority !== undefined && <small>Priority {r.priority}</small>}</td>
                <td data-label="Name"><CopyValue value={r.name} label={`${r.type} name`} /></td>
                <td data-label="Value"><CopyValue value={r.value} label={`${r.type} value`} /></td>
                <td data-label="Seen">{found ? <span className={`ea-pill is-${found[i] ? "verified" : "pending"}`}>{found[i] ? "Yes" : "Not yet"}</span> : <span className="ea-pill">Not checked</span>}</td>
              </tr>)}</tbody>
            </table></div>
          </div>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="campaign-actions">
          {sender.status !== "verified" && sender.pause_reason !== "reputation" && <button type="button" className="button primary" disabled={!!pending || !serviceOn} onClick={() => void run("check")}><RefreshCw className={pending === "check" ? "spin" : undefined} size={15} />{pending === "check" ? "Checking…" : "Check now"}</button>}
          <button type="button" className="button secondary" disabled={!!pending} onClick={() => setEditing(true)}>Edit details</button>
        </div>
      </>}
    </section>
  );
}

/** /admin/email-sender: the address each shop's marketing emails come from. */
export function EmailSenderView({ shops, service }: { shops: SenderShopView[]; service: "off" | "waiting" | "live" }) {
  return <>
    {service === "off" && <p className="ea-note" role="status">Sending from your own domain is being switched on for PodStore. You can connect a domain now; the set-up below opens soon. Your campaigns keep working as they do today.</p>}
    {service === "waiting" && <p className="ea-note" role="status">You can set up your domain now. Sending opens as soon as PodStore&apos;s email service is approved, and your campaigns keep working as they do today until then.</p>}
    {shops.map((shop) => <ShopSender key={shop.id} shop={shop} serviceOn={service !== "off"} />)}
  </>;
}
