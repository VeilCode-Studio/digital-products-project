"use client";
import { Fragment, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight, CircleCheck, Clock, Copy, EllipsisVertical, Globe, Info, ListChecks, Pause, Pencil, Search, Settings, TriangleAlert, Workflow, type LucideIcon } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { newHome, senderForm, SenderPanel, type PanelStep, type SenderForm, type SenderShopView } from "@/components/email-sender-panel";
import { OWN_SHOP, senderStage, type SenderStage } from "@/lib/email-automations-shared";
import type { SenderView } from "@/lib/email-senders";

type Result = { sender: SenderView; found: boolean[] };
type Tab = "all" | "attention" | "ready";

const STAGES: Record<SenderStage, { label: string; Icon: LucideIcon }> = {
  domain: { label: "Needs domain", Icon: TriangleAlert }, setup: { label: "Setup required", Icon: Settings }, verify: { label: "Verify domain", Icon: Clock },
  paused: { label: "Paused", Icon: Pause }, ready: { label: "Ready", Icon: CircleCheck },
};
const ORDER: SenderStage[] = ["paused", "setup", "verify", "domain", "ready"];
const TABS: { key: Tab; label: string }[] = [{ key: "all", label: "All stores" }, { key: "attention", label: "Needs attention" }, { key: "ready", label: "Ready" }];
const STATUSES = [{ value: "all", label: "All statuses" }, ...(Object.keys(STAGES) as SenderStage[]).map((value) => ({ value, label: STAGES[value].label }))];
const SORTS = [{ value: "az", label: "Store name (A–Z)" }, { value: "za", label: "Store name (Z–A)" }, { value: "status", label: "Needs attention first" }];
const SIZES = [10, 25, 50].map((n) => ({ value: String(n), label: String(n) }));
const TONES = ["purple", "blue", "green", "rose", "amber"];

// Wide enough for the panel to sit beside the list instead of over it.
const WIDE = "(min-width: 1240px)";
const watchWide = (change: () => void) => { const media = window.matchMedia(WIDE); media.addEventListener("change", change); return () => media.removeEventListener("change", change); };

async function call(body: Record<string, unknown>) {
  const response = await fetch("/api/admin/email-sender", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data as Result;
}

function Picker({ id, label, value, items, onChange }: { id: string; label: string; value: string; items: { value: string; label: string }[]; onChange: (value: string) => void }) {
  return (
    <div className="es-picker">
      <label htmlFor={id}>{label}</label>
      <Select items={items} value={value} onValueChange={(v) => { if (v) onChange(String(v)); }}>
        <SelectTrigger id={id} className="es-select"><SelectValue /></SelectTrigger>
        <SelectContent>{items.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
}

/** A long address wraps at its dots rather than in the middle of a word. */
const Breakable = ({ text }: { text: string }) => <>{text.split(".").map((part, i) => <Fragment key={i}>{i > 0 && <>.<wbr /></>}{part}</Fragment>)}</>;
const removed = (shop: SenderShopView) => shop.sender?.pause_reason === "domain_removed";
const domainsHref = (shop: SenderShopView) => (shop.id === OWN_SHOP ? "/admin/domains" : `/admin/domains?product=storefront:${shop.id}`);

/** Works, and has nothing left to do: a sender whose store has moved on still has its own move to make. */
const finished = (shop: SenderShopView & { stage: SenderStage }) => shop.stage === "ready" && !shop.sender?.moving && !newHome(shop);

/** /admin/email-sender: the address each shop's marketing emails come from. */
export function EmailSenderView({ shops: saved, service, selected }: { shops: SenderShopView[]; service: "off" | "waiting" | "live"; selected?: string }) {
  const router = useRouter(), [dock, setDock] = useState<HTMLDivElement | null>(null);
  const docked = useSyncExternalStore(watchWide, () => window.matchMedia(WIDE).matches, () => true);
  const [results, setResults] = useState<Record<string, Result>>({});
  const [drafts, setDrafts] = useState<Record<string, SenderForm>>({});
  const [panel, setPanel] = useState<{ id: string; step: PanelStep; open: boolean }>(() => {
    // A link from Domains opens that shop, once it has something to set up.
    const shop = saved.find((s) => s.id === selected && (s.domains.length > 0 || s.sender)), stage = shop && senderStage(shop.sender, shop.domains.length > 0);
    return { id: shop?.id ?? "", step: stage === "verify" || shop?.sender?.moving || (stage === "paused" && !removed(shop!)) ? 2 : 1, open: !!shop && (stage !== "paused" || !removed(shop) || shop.domains.length > 0) };
  });
  const [pending, setPending] = useState<"save" | "check" | null>(null), [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("all"), [text, setText] = useState(""), [status, setStatus] = useState("all"), [sort, setSort] = useState("az");
  const [size, setSize] = useState(25), [asked, setAsked] = useState(1);

  const shops = saved.map((shop, i) => {
    const current = { ...shop, sender: results[shop.id]?.sender ?? shop.sender };
    return { ...current, stage: senderStage(current.sender, current.domains.length > 0), tone: TONES[i % TONES.length] };
  });
  const ready = shops.filter(finished).length;
  const counts: Record<Tab, number> = { all: shops.length, attention: shops.length - ready, ready };
  const wanted = text.trim().toLowerCase();
  const rows = shops
    .filter((s) => tab === "all" || (tab === "ready") === finished(s))
    .filter((s) => status === "all" || s.stage === status)
    .filter((s) => !wanted || [s.name, s.sender?.address, s.pendingDomain, ...s.domains.map((d) => d.hostname)].some((value) => value?.toLowerCase().includes(wanted)))
    .sort((a, b) => (sort === "status" ? ORDER.indexOf(a.stage) - ORDER.indexOf(b.stage) : 0) || a.name.localeCompare(b.name) * (sort === "za" ? -1 : 1));
  const pages = Math.max(1, Math.ceil(rows.length / size)), page = Math.min(asked, pages);
  const shown = rows.slice((page - 1) * size, page * size);
  const clear = () => { setTab("all"); setText(""); setStatus("all"); setAsked(1); };

  const active = shops.find((s) => s.id === panel.id) ?? null;
  const open = (shop: (typeof shops)[number], step: PanelStep = shop.stage === "verify" || shop.sender?.moving || (shop.stage === "paused" && !removed(shop)) ? 2 : 1) => { setError(""); setPanel({ id: shop.id, step, open: true }); };
  const close = () => setPanel((p) => ({ ...p, open: false }));
  const drop = (id: string) => setDrafts((all) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== id)));
  const form = active ? drafts[active.id] ?? senderForm(active) : null;

  const run = async (action: "save" | "check") => {
    if (!active || !form) return;
    setPending(action); setError("");
    try {
      const result = await call({ action, shop: active.id, ...(action === "save" ? form : {}) }), { sender } = result;
      setResults((all) => ({ ...all, [active.id]: result }));
      if (action === "save") drop(active.id);
      setPanel((p) => (p.id === active.id ? { ...p, step: 2 } : p));
      if (sender.moving) toast.info(action === "save" ? "Saved. Now verify the new domain" : "Not verified yet", { description: `Emails keep sending from ${sender.address} until it is.` });
      else if (sender.status === "verified") toast.success("Ready to send", { description: `${active.name} sends from ${sender.address}.` });
      else if (sender.status === "paused") toast.warning("Sending is paused");
      else toast.info(sender.auto_dns ? "Records added" : action === "save" ? "Saved. Now add the records" : "Not verified yet", { description: sender.auto_dns ? "They usually take a few minutes to be recognised. We keep checking." : "We check again on our own, so you can leave this page." });
      router.refresh();
    } catch (failure) { setError((failure as Error).message); }
    setPending(null);
  };

  return (
    <div className={`es-page${panel.open && active ? " is-open" : ""}`}>
      <div className="es-main">
        <header className="es-title"><h1>Email senders</h1><p>Manage sending identities across your stores.</p></header>
        {service !== "live" && <p className="es-banner" role="status"><Info size={18} aria-hidden="true" />{service === "waiting" ? "Custom sending is awaiting activation. You can prepare domains and sender details now." : "Custom sending is being switched on for PodStore. You can connect your domains now."}</p>}

        <div className="es-tabs" role="group" aria-label="Show stores">
          {TABS.map((t) => <button key={t.key} type="button" aria-pressed={tab === t.key} onClick={() => { setTab(t.key); setAsked(1); }}>{t.label}<span>{counts[t.key]}</span></button>)}
        </div>
        <div className="es-filters">
          <label className="es-search"><Search size={17} aria-hidden="true" /><input type="search" value={text} onChange={(e) => { setText(e.target.value); setAsked(1); }} placeholder="Search stores or domains" aria-label="Search stores or domains" /></label>
          <Picker id="es-status" label="Status" value={status} items={STATUSES} onChange={(v) => { setStatus(v); setAsked(1); }} />
          <Picker id="es-sort" label="Sort by" value={sort} items={SORTS} onChange={setSort} />
        </div>

        <div className="es-card">
          {shown.length ? <table className="es-table">
            <thead><tr><th scope="col">Store</th><th scope="col">Sending domain</th><th scope="col">Status</th><th scope="col">Action</th><th scope="col"><span className="sl-sr">More</span></th></tr></thead>
            <tbody>{shown.map((shop) => {
              const { label, Icon } = STAGES[shop.stage], domain = shop.sender?.domain ?? shop.domains[0]?.hostname;
              const home = newHome(shop), move = shop.sender?.moving, done = finished(shop);
              const act = shop.stage === "setup" ? "Set up sender" : shop.stage === "verify" || move ? "Verify domain" : shop.stage === "paused" ? "Review" : home ? "Move sender" : "Manage";
              const needsDomain = shop.stage === "domain" || (removed(shop) && !shop.domains.length);
              return (
                <tr key={shop.id} className={panel.open && panel.id === shop.id ? "is-selected" : undefined}>
                  <th scope="row"><span className="es-store"><i className={`is-${shop.tone}`} aria-hidden="true">{[...shop.name][0]?.toUpperCase()}</i><span><strong>{shop.name}</strong>{shop.note && <small>({shop.note})</small>}</span></span></th>
                  <td className={domain ? "es-domain" : "es-domain is-empty"}>{domain ? <><Breakable text={domain} />{(move || home) && <small>{move ? <>Moving to <Breakable text={move.domain} /></> : <>Your store is now at <Breakable text={home!.hostname} /></>}</small>}</> : (shop.pendingDomain ? <><Breakable text={shop.pendingDomain} /><small>Not connected yet</small></> : "No domain connected")}</td>
                  <td><span className={`es-status is-${shop.stage}`}><Icon size={14} aria-hidden="true" />{label}</span></td>
                  <td className="es-action">{needsDomain
                    ? <Link className="button secondary" href={domainsHref(shop)} aria-label={`Connect domain for ${shop.name}`}>Connect domain</Link>
                    : <button type="button" className={`button ${done ? "secondary" : "primary"}`} onClick={() => { if (home && shop.stage === "ready") setDrafts((all) => ({ ...all, [shop.id]: { ...(all[shop.id] ?? senderForm(shop)), domainId: home.id } })); open(shop); }} aria-label={`${act} for ${shop.name}`}>{act}</button>}</td>
                  <td className="es-more">
                    <DropdownMenu modal={false}>
                      <DropdownMenuTrigger className="es-icon-button" aria-label={`More for ${shop.name}`}><EllipsisVertical size={18} aria-hidden="true" /></DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="es-menu">
                        {shop.domains.length > 0 && <DropdownMenuItem onClick={() => open(shop, 1)}><Pencil aria-hidden="true" />{shop.sender ? "Edit sender details" : "Set up sender"}</DropdownMenuItem>}
                        {shop.sender && !removed(shop) && <DropdownMenuItem onClick={() => open(shop, 2)}><ListChecks aria-hidden="true" />Domain verification</DropdownMenuItem>}
                        {shop.sender && <DropdownMenuItem onClick={() => { void navigator.clipboard.writeText(shop.sender!.address).then(() => toast.success("Address copied"), () => toast.error("Copying didn't work.")); }}><Copy aria-hidden="true" />Copy sending address</DropdownMenuItem>}
                        <DropdownMenuItem render={<Link href={domainsHref(shop)} />}><Globe aria-hidden="true" />Open Domains</DropdownMenuItem>
                        <DropdownMenuItem render={<Link href={`/admin/automations?shop=${shop.id}`} />}><Workflow aria-hidden="true" />Email automations</DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </td>
                </tr>
              );
            })}</tbody>
          </table> : <div className="es-none"><strong>{tab === "ready" && !ready ? "No stores are ready yet" : "No stores match"}</strong><p>{tab === "ready" && !ready ? "A store moves here once its domain is verified." : "Try a different name or domain, or clear the filters."}</p><button type="button" className="button secondary" onClick={clear}>Show all stores</button></div>}
        </div>

        <footer className="es-pager">
          <span>{rows.length} {rows.length === 1 ? "store" : "stores"}</span>
          <div>
            <Picker id="es-size" label="Rows per page" value={String(size)} items={SIZES} onChange={(v) => { setSize(Number(v)); setAsked(1); }} />
            <nav aria-label="Pages">
              <button type="button" className="es-icon-button" disabled={page <= 1} onClick={() => setAsked(page - 1)} aria-label="Previous page"><ChevronLeft size={18} aria-hidden="true" /></button>
              <span className="es-page-now" aria-current="page"><span className="sl-sr">Page </span>{page}{pages > 1 && <span className="sl-sr"> of {pages}</span>}</span>
              <button type="button" className="es-icon-button" disabled={page >= pages} onClick={() => setAsked(page + 1)} aria-label="Next page"><ChevronRight size={18} aria-hidden="true" /></button>
            </nav>
          </div>
        </footer>
      </div>

      <div className="es-dock" ref={setDock}>
        <SenderPanel shop={active} open={panel.open} docked={docked} container={dock} step={panel.step} onStep={(step) => { setError(""); setPanel((p) => ({ ...p, step })); }}
          form={form} onChange={(patch) => { if (active && form) setDrafts((all) => ({ ...all, [active.id]: { ...form, ...patch } })); }}
          onClose={close} onCancel={() => { if (active) drop(active.id); setError(""); close(); }} onRun={(action) => void run(action)}
          pending={pending} error={error} found={active ? results[active.id]?.found ?? null : null} serviceOn={service !== "off"} />
      </div>
    </div>
  );
}
