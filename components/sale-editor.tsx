"use client";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, AppWindow, Check, Copy, ExternalLink, Link2, LoaderCircle, Mail, Megaphone, Play, Square, Timer, Trash2 } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DateTimeField } from "@/components/date-time-field";
import { InstallAppButton } from "@/components/apps-view";
import { PopupView } from "@/components/popup-view";
import { Countdown } from "@/components/countdown";
import { SaleStateChip, saleDates } from "@/components/sales-list";
import { DEFAULT_CONTENT } from "@/lib/popups-shared";
import { formatMoney } from "@/lib/store-config";
import { offerLabel, type Offer } from "@/lib/code-scope";
import { draftTexts, followTexts, SALE_EYEBROW, SALE_PARTS, saleMoment, suggestCode, whatIsOnSale, type SaleFacts, type SalePart, type SaleProfit, type SaleScope, type SaleTexts } from "@/lib/sales-shared";
import type { SaleDetail } from "@/lib/sales";
import type { SaleShop } from "@/lib/sale-shops";

const DAY = 86_400_000;
const KINDS = [{ value: "percent", label: "Percentage off" }, { value: "amount", label: "Fixed amount off" }];
const PARTS: Record<SalePart, { label: string; text: string; Icon: typeof Timer }> = {
  popup: { label: "Pop-up", text: "Shows once per visit, a few seconds after the page opens.", Icon: AppWindow },
  countdown: { label: "Countdown", text: "A bar that counts down to the real end of the sale.", Icon: Timer },
  announcement: { label: "Announcement bar", text: "Stands in for your own message, which returns when the sale ends.", Icon: Megaphone },
  email: { label: "Email", text: "A draft for this storefront's subscribers. You review and send it yourself.", Icon: Mail },
  link: { label: "Short link", text: "Opens the sale with the code already in the bag.", Icon: Link2 },
};
const clean = (value: string) => value.toUpperCase().replace(/[\s_]+/g, "").replace(/[^A-Z0-9-]/g, "").replace(/-+/g, "-").replace(/^-|-$/g, "");
const upcoming = (iso: string | null) => !!iso && Date.parse(iso) > Date.now();
/** Whether the end leaves any time for the sale. */
const endsAfter = (endsAt: string, startsAt: string | null) => Date.parse(endsAt) > (startsAt ? Date.parse(startsAt) : Date.now());
const inWeek = () => { const date = new Date(Date.now() + 7 * DAY); date.setHours(23, 59, 0, 0); return date; };
const endOfSunday = () => { const date = new Date(); date.setDate(date.getDate() + ((7 - date.getDay()) % 7 || 7)); date.setHours(23, 59, 0, 0); return date; };

type Draft = {
  name: string; storefrontId: string; kind: "percent" | "amount"; value: string; scope: SaleScope; collectionId: string | null; productIds: string[];
  code: string; ownCode: boolean; startsAt: string | null; endsAt: string; timeZone: string; parts: SalePart[]; emailFirst: boolean; linkSlug: string; texts: SaleTexts;
};
const offerOf = (d: Pick<Draft, "kind" | "value">): Offer => d.kind === "percent"
  ? { percent_off: Math.round(Number(d.value)) || 0, amount_off: null, currency: null } : { percent_off: null, amount_off: Math.round(Number(d.value) * 100) || 0, currency: "usd" };
const factsOf = (d: Omit<Draft, "texts">, shops: SaleShop[]): SaleFacts => {
  const shop = shops.find((entry) => entry.id === d.storefrontId);
  return {
    offer: offerLabel(offerOf(d)), what: whatIsOnSale({ scope: d.scope, collection_id: d.collectionId, product_ids: d.productIds }, shop?.collections ?? [], shop?.products ?? []),
    code: clean(d.code), endsAt: d.endsAt, timeZone: d.timeZone, storeName: shop?.name ?? "", emailFirst: d.emailFirst,
  };
};

class CallError extends Error { constructor(message: string, readonly profit = false) { super(message); } }
async function call(body: Record<string, unknown>, signal?: AbortSignal) {
  const response = await fetch("/api/admin/sales", { method: "POST", signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new CallError(data.error || "Something went wrong. Please try again.", JSON.stringify(data).includes("SALE_PROFIT_CHECK"));
  return data;
}

const nothing = () => () => {};
type Props = { initial: SaleDetail | null; shops: SaleShop[]; apps: { popup: boolean; countdown: boolean }; fontClass: string };
/** Dates are in the owner's own time zone, which only their browser knows, so the form starts there. */
export function SaleEditor(props: Props) {
  const ready = useSyncExternalStore(nothing, () => true, () => false);
  return ready ? <Editor {...props} /> : <div className="sale-loading" role="status">Opening the sale…</div>;
}

function Editor({ initial, shops, apps, fontClass }: Props) {
  const router = useRouter();
  const [sale, setSale] = useState(initial);
  const state = sale?.state ?? "Draft";
  const begun = !!sale && sale.status !== "draft", over = state === "Ended" || state === "Stopped", running = state === "Running";
  const [draft, setDraft] = useState<Draft>(() => {
    if (initial) return {
      name: initial.name, storefrontId: initial.storefront_id, kind: initial.percent_off ? "percent" : "amount", value: String(initial.percent_off ?? (initial.amount_off ?? 0) / 100),
      scope: initial.scope, collectionId: initial.collection_id, productIds: initial.product_ids, code: initial.code, ownCode: true,
      startsAt: initial.status === "draft" && Date.parse(initial.starts_at) <= Date.now() ? null : initial.starts_at, endsAt: initial.ends_at, timeZone: initial.time_zone,
      parts: initial.parts, emailFirst: initial.email_first, linkSlug: initial.linkSlug, texts: initial.texts,
    };
    const shop = shops.find((entry) => entry.published && entry.products.length) ?? shops.find((entry) => entry.published) ?? shops[0];
    const start: Omit<Draft, "texts"> = {
      name: "", storefrontId: shop.id, kind: "percent", value: "20", scope: "storefront", collectionId: null, productIds: [], code: "SAVE20", ownCode: false, startsAt: null,
      endsAt: inWeek().toISOString(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, parts: SALE_PARTS.filter((part) => part === "popup" ? apps.popup : part === "countdown" ? apps.countdown : true),
      emailFirst: false, linkSlug: "",
    };
    return { ...start, texts: draftTexts(factsOf(start, shops)) };
  });
  const [touched, setTouched] = useState(!initial);
  const [pending, setPending] = useState<"save" | "start" | "stop" | "delete" | null>(null);
  const [confirm, setConfirm] = useState<"start" | "stop" | "delete" | "change" | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState("");
  const [view, setView] = useState<"shop" | "email">("shop");
  const shop = shops.find((entry) => entry.id === draft.storefrontId);

  /** One place for every change, so the drafted words always follow the offer, code and dates. */
  const set = (patch: Partial<Draft>) => {
    setTouched(true); setError("");
    setDraft((current) => {
      const next = { ...current, ...patch };
      if (!next.ownCode && (patch.value !== undefined || patch.kind)) next.code = suggestCode(offerOf(next));
      return patch.texts ? next : { ...next, texts: followTexts(factsOf(current, shops), factsOf(next, shops), current.texts) };
    });
  };
  const word = (key: keyof SaleTexts, value: string) => set({ texts: { ...draft.texts, [key]: value } });

  const value = Number(draft.value), code = clean(draft.code);
  const problem = draft.kind === "percent" && (!Number.isInteger(value) || value < 1 || value > 90) ? "Choose a percentage from 1 to 90."
    : draft.kind === "amount" && (!(value > 0) || value > 1000) ? "Choose an amount between 0.01 and 1,000."
    : draft.scope === "collection" && !draft.collectionId ? "Choose a collection."
    : draft.scope === "products" && !draft.productIds.length ? "Choose at least one product."
    : code.length < 3 || code.length > 24 ? "The code needs 3 to 24 letters or numbers."
    : !draft.parts.length ? "Choose at least one place for the sale to appear."
    : !endsAfter(draft.endsAt, draft.startsAt) ? "The end must be after the start." : null;

  const target = useMemo(() => JSON.stringify({ storefrontId: draft.storefrontId, kind: draft.kind, value: Number(draft.value), currency: "usd", scope: draft.scope, collectionId: draft.collectionId, productIds: draft.productIds }), [draft.storefrontId, draft.kind, draft.value, draft.scope, draft.collectionId, draft.productIds]);
  const checkable = !over && !(problem && /percentage|amount|collection|product/.test(problem));
  const [checked, setChecked] = useState<{ for: string; profit: SaleProfit | null; error: string } | null>(null);
  useEffect(() => {
    if (!checkable) return;
    const control = new AbortController();
    const timer = setTimeout(async () => {
      try { const data = await call({ action: "check", ...JSON.parse(target) }, control.signal); setChecked({ for: target, profit: data.profit, error: "" }); }
      catch (failure) { if (!control.signal.aborted) setChecked({ for: target, profit: null, error: (failure as Error).message }); }
    }, 350);
    return () => { clearTimeout(timer); control.abort(); };
  }, [target, checkable]);
  const profit = checked?.for === target ? checked.profit : null;
  const risky = !!profit && (profit.losses > 0 || profit.unknown > 0);

  const save = async () => {
    const { sale: saved } = await call({
      action: "save", id: sale?.id, name: draft.name, ...JSON.parse(target), code: draft.code, startsAt: draft.startsAt ?? (begun ? undefined : new Date().toISOString()), endsAt: draft.endsAt,
      timeZone: draft.timeZone, parts: draft.parts, emailFirst: draft.emailFirst, linkSlug: draft.linkSlug, texts: draft.texts,
    });
    adopt(saved);
    return saved as SaleDetail;
  };
  const adopt = (saved: SaleDetail) => {
    setSale(saved); setTouched(false);
    setDraft((current) => ({ ...current, name: saved.name, code: saved.code, ownCode: true, linkSlug: saved.linkSlug, texts: saved.texts, endsAt: saved.ends_at, ...(saved.status !== "draft" ? { startsAt: saved.starts_at } : {}) }));
    // The address follows the saved sale without loading the page again.
    window.history.replaceState(null, "", `/admin/discounts/sale/${saved.id}`);
  };
  const run = async (what: NonNullable<typeof pending>, work: () => Promise<void>) => {
    setPending(what); setError("");
    try { await work(); } catch (failure) { setError((failure as Error).message); toast.error((failure as Error).message); }
    setPending(null); setConfirm(null);
  };
  const saveDraft = () => run("save", async () => { await save(); toast.success(begun ? "Sale updated everywhere" : "Draft saved", begun ? undefined : { description: "Nothing shows to shoppers until you start it." }); });
  const start = () => run("start", async () => {
    const saved = touched || !sale ? await save() : sale;
    const { sale: started } = await call({ action: "start", id: saved.id, acknowledged: accepted });
    adopt(started);
    toast.success(started.state === "Running" ? "Your sale is on" : "Your sale is scheduled", { description: started.state === "Running" ? "Every part you ticked is live." : saleDates(started) });
  });
  const stop = () => run("stop", async () => { const { sale: stopped } = await call({ action: "stop", id: sale!.id }); adopt(stopped); toast.success("Sale stopped everywhere"); });
  const remove = () => run("delete", async () => { await call({ action: "delete", id: sale!.id }); toast.success("Draft deleted"); router.push("/admin/discounts"); });

  const togglePart = (part: SalePart, on: boolean) => set({ parts: SALE_PARTS.filter((entry) => entry === part ? on : draft.parts.includes(entry)) });
  const has = (part: SalePart) => draft.parts.includes(part);
  const offer = offerLabel(offerOf(draft));
  const emailGone = !!sale?.emailStatus && sale.emailStatus !== "draft";
  const scopes = [{ value: "storefront", label: "Everything in it" }, { value: "collection", label: "One collection" }, { value: "products", label: "Products I choose" }];

  return <>
    <header className="sale-head">
      <div>
        <div className="sale-title"><h1>{sale ? sale.name : "Run a sale"}</h1>{sale && <SaleStateChip state={state} />}</div>
        <p>{sale ? `${sale.storefront} · ${saleDates(sale)}` : "Choose the offer and the dates once. PodStore drafts every part, and they start and stop together."}</p>
      </div>
      {!over && <div className="sale-head-actions">
        {begun && <button type="button" className="button secondary sale-stop" disabled={!!pending} onClick={() => setConfirm("stop")}><Square size={14} />{pending === "stop" ? "Stopping…" : "Stop sale"}</button>}
        {sale && !begun && <button type="button" className="button secondary" disabled={!!pending} onClick={() => setConfirm("delete")} aria-label="Delete this draft"><Trash2 size={15} /></button>}
        <button type="button" className={`button ${begun ? "primary" : "secondary"}`} disabled={!!pending || !!problem || !touched} onClick={() => begun && emailGone ? setConfirm("change") : void saveDraft()}>{pending === "save" ? "Saving…" : begun ? "Save changes" : "Save draft"}</button>
        {!begun && <button type="button" className="button primary" disabled={!!pending || !!problem || !profit} onClick={() => { setAccepted(false); setConfirm("start"); }}><Play size={14} />{pending === "start" ? "Starting…" : "Start sale"}</button>}
      </div>}
    </header>
    {error && <p className="form-error sale-error" role="alert">{error}</p>}
    {sale?.emailOutdated && <p className="sale-notice" role="status"><AlertTriangle size={16} aria-hidden="true" />The email for this sale went out before you changed it, so some people were told something else. Consider writing to them again from Email campaigns.</p>}

    {sale && begun && <section className="sale-results" aria-label="Results">
      <div><span>Views</span><strong>{sale.results.views.toLocaleString("en-US")}</strong><small>{sale.results.popupViews} pop-up · {sale.results.linkClicks} link</small></div>
      <div><span>Sign-ups</span><strong>{sale.results.signups.toLocaleString("en-US")}</strong><small>{sale.email_first ? "From the pop-up" : "The pop-up shows the code without asking"}</small></div>
      <div><span>Orders</span><strong>{sale.results.orders}</strong><small>Used {sale.code} or came by the link</small></div>
      <div><span>Revenue</span><strong>{formatMoney(sale.results.revenue, sale.results.currency ?? "usd")}</strong><small>{sale.results.discounted ? `After ${formatMoney(sale.results.discounted, sale.results.currency ?? "usd")} off and refunds` : "After refunds"}</small></div>
      <div><span>Email</span><strong>{sale.results.emailsSent.toLocaleString("en-US")}</strong><small>{emailGone ? "Sent to" : sale.emailId ? "Not sent yet" : "Not part of this sale"}</small></div>
    </section>}

    <div className="sale-layout">
      <div className="sale-form">
        <fieldset className="workspace-panel sale-panel" disabled={over || !!pending}>
          <legend className="sl-sr">Offer and dates</legend>
          <h2>Offer and dates</h2>
          <div className="sale-grid">
            <div className="sl-field"><span className="sl-label" id="sale-kind">Offer</span>
              <Select items={KINDS} value={draft.kind} disabled={over} onValueChange={(next) => { if (next) set({ kind: next as Draft["kind"], value: next === "percent" ? "20" : "5" }); }}>
                <SelectTrigger aria-labelledby="sale-kind" className="sl-trigger"><SelectValue /></SelectTrigger><SelectContent>{KINDS.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
              </Select></div>
            <label className="sl-field"><span className="sl-label">{draft.kind === "percent" ? "Percent off" : "Amount off each order ($)"}</span><input type="number" inputMode="decimal" min={draft.kind === "percent" ? 1 : 0.01} max={draft.kind === "percent" ? 90 : 1000} step={draft.kind === "percent" ? 1 : 0.01} value={draft.value} onChange={(event) => set({ value: event.target.value })} /></label>
            <label className="sl-field"><span className="sl-label">Code</span><input value={draft.code} disabled={begun} maxLength={30} autoCapitalize="characters" autoCorrect="off" spellCheck={false} onChange={(event) => set({ code: event.target.value.toUpperCase(), ownCode: true })} onBlur={() => set({ code })} /><small className="sl-hint">{begun ? "Fixed once a sale has started." : "One code for every part."}</small></label>
            <div className="sl-field"><span className="sl-label">Starts</span>
              {running || over ? <span className="sale-fixed">{saleMoment(draft.startsAt ?? draft.endsAt, draft.timeZone)}</span>
                : <DateTimeField label="Starts" placeholder={begun ? "Choose a start" : "When I press Start"} value={draft.startsAt} onChange={(startsAt) => set({ startsAt: startsAt ?? (begun ? new Date().toISOString() : null) })} presets={[{ label: "Tomorrow 9 AM", value: () => { const date = new Date(Date.now() + DAY); date.setHours(9, 0, 0, 0); return date; } }]} />}</div>
            <div className="sl-field"><span className="sl-label">Ends</span>
              {over ? <span className="sale-fixed">{saleMoment(sale!.stopped_at ?? draft.endsAt, draft.timeZone)}</span>
                : <DateTimeField label="Ends" placeholder="Choose an end" value={draft.endsAt} min={draft.startsAt ?? new Date().toISOString()} defaultTime={{ hour: 23, minute: 59 }} onChange={(endsAt) => { if (endsAt) set({ endsAt }); }} presets={[{ label: "In 24 hours", value: () => new Date(Date.now() + DAY) }, { label: "End of Sunday", value: endOfSunday }]} />}</div>
            <label className="sl-field"><span className="sl-label">Name <span className="optional">only you see it</span></span><input value={draft.name} maxLength={60} placeholder={`${offer} at ${shop?.name ?? "your store"}`} onChange={(event) => set({ name: event.target.value })} /></label>
          </div>
        </fieldset>

        <fieldset className="workspace-panel sale-panel" disabled={over || !!pending}>
          <legend className="sl-sr">What is on sale</legend>
          <h2>What&apos;s on sale</h2>
          <div className="sale-grid is-two">
            <div className="sl-field"><span className="sl-label" id="sale-shop">Storefront</span>
              <Select items={shops.map((entry) => ({ value: entry.id, label: entry.name }))} value={draft.storefrontId} disabled={begun} onValueChange={(next) => { if (next) set({ storefrontId: String(next), scope: "storefront", collectionId: null, productIds: [] }); }}>
                <SelectTrigger aria-labelledby="sale-shop" className="sl-trigger"><SelectValue /></SelectTrigger><SelectContent>{shops.map((entry) => <SelectItem key={entry.id} value={entry.id}>{entry.name}</SelectItem>)}</SelectContent>
              </Select>
              <small className={`sl-hint${shop?.published ? "" : " is-warn"}`}>{shop?.published ? "The code is refused in your other stores." : "Publish this storefront before you start the sale."}</small></div>
            <div className="sl-field"><span className="sl-label" id="sale-scope">Works on</span>
              <Select items={scopes} value={draft.scope} disabled={over} onValueChange={(next) => { if (next) set({ scope: next as SaleScope, collectionId: next === "collection" ? shop?.collections[0]?.id ?? null : null, productIds: [] }); }}>
                <SelectTrigger aria-labelledby="sale-scope" className="sl-trigger"><SelectValue /></SelectTrigger><SelectContent>{scopes.map((item) => <SelectItem key={item.value} value={item.value} disabled={item.value === "collection" && !shop?.collections.length}>{item.label}</SelectItem>)}</SelectContent>
              </Select></div>
            {draft.scope === "collection" && shop && <div className="sl-field sl-wide"><span className="sl-label" id="sale-collection">Collection</span>
              <Select items={shop.collections.map((entry) => ({ value: entry.id, label: entry.name }))} value={draft.collectionId ?? ""} disabled={over} onValueChange={(next) => { if (next) set({ collectionId: String(next) }); }}>
                <SelectTrigger aria-labelledby="sale-collection" className="sl-trigger"><SelectValue placeholder="Choose a collection" /></SelectTrigger><SelectContent>{shop.collections.map((entry) => <SelectItem key={entry.id} value={entry.id}>{entry.name} ({entry.count})</SelectItem>)}</SelectContent>
              </Select><small className="sl-hint">Products you add to it later are on sale too.</small></div>}
            {draft.scope === "products" && shop && <div className="sl-field sl-wide"><span className="sl-label">Products <span className="optional">{draft.productIds.length} chosen</span></span>
              <ProductPicker products={shop.products} chosen={draft.productIds} onChange={(productIds) => set({ productIds })} /></div>}
          </div>
        </fieldset>

        <section className="workspace-panel sale-panel" aria-labelledby="sale-profit-title">
          <div className="sale-panel-head"><h2 id="sale-profit-title">Profit left per sale</h2><span>After the product, delivery and card fees</span></div>
          {over ? <p className="sale-quiet">This sale is over.</p> : !checkable ? <p className="sale-quiet">{problem}</p>
            : checked?.for !== target ? <p className="sale-quiet"><LoaderCircle className="spin" size={15} />Working it out…</p>
            : checked.error ? <p className="form-error" role="alert">{checked.error}</p>
            : <ProfitTable profit={profit!} amountOff={draft.kind === "amount"} />}
        </section>

        <fieldset className="workspace-panel sale-panel" disabled={over || !!pending}>
          <legend className="sl-sr">Where it appears</legend>
          <div className="sale-panel-head"><h2>Where it appears</h2><span>PodStore writes each part. Change any words you like.</span></div>
          <div className="sale-parts">{SALE_PARTS.map((part) => {
            const { label, text, Icon } = PARTS[part], missing = (part === "popup" && !apps.popup) || (part === "countdown" && !apps.countdown), on = has(part);
            return <div key={part} className={`sale-part${on ? " is-on" : ""}`}>
              <div className="sale-part-head"><span className="sale-part-icon" aria-hidden="true"><Icon size={18} /></span><div><strong id={`part-${part}`}>{label}</strong><small>{text}</small></div>
                {missing ? sale || touched ? <InstallPart part={part} /> : null : <Switch checked={on} disabled={over} aria-labelledby={`part-${part}`} onCheckedChange={(next) => togglePart(part, next)} />}</div>
              {on && <div className="sale-part-body">
                {part === "popup" && <>
                  <label className="sl-field"><span className="sl-label">Heading</span><input value={draft.texts.popupHeading} maxLength={120} onChange={(event) => word("popupHeading", event.target.value)} /></label>
                  <label className="sl-field"><span className="sl-label">Message</span><textarea rows={2} value={draft.texts.popupBody} maxLength={400} onChange={(event) => word("popupBody", event.target.value)} /></label>
                  <label className="sale-check"><Checkbox checked={draft.emailFirst} disabled={over} onCheckedChange={(next) => set({ emailFirst: next === true })} /><span>Ask for an email address before showing the code<small>The announcement bar then leaves the code out.</small></span></label>
                  {sale?.popupId && <Link className="sale-more" href={`/admin/popups?edit=${sale.popupId}`}>Change its design<ExternalLink size={13} /></Link>}
                </>}
                {part === "countdown" && <label className="sl-field"><span className="sl-label">Words before the clock</span><input value={draft.texts.countdownLabel} maxLength={80} onChange={(event) => word("countdownLabel", event.target.value)} /></label>}
                {part === "announcement" && <label className="sl-field"><span className="sl-label">Message</span><input value={draft.texts.announcement} maxLength={180} onChange={(event) => word("announcement", event.target.value)} /></label>}
                {part === "email" && (emailGone ? <p className="sale-quiet"><Check size={15} />This email has gone out, so it can&apos;t be changed.</p> : <>
                  <label className="sl-field"><span className="sl-label">Subject</span><input value={draft.texts.emailSubject} maxLength={150} onChange={(event) => word("emailSubject", event.target.value)} /></label>
                  <label className="sl-field"><span className="sl-label">Email</span><textarea rows={7} value={draft.texts.emailBody} onChange={(event) => word("emailBody", event.target.value)} /></label>
                  {sale?.emailId && !over && <Link className="sale-more" href={`/admin/campaigns?edit=${sale.emailId}`}>{running ? "Review and send" : "Choose who gets it"}<ExternalLink size={13} /></Link>}
                </>)}
                {part === "link" && (sale?.linkUrl ? <LinkField url={sale.linkUrl} slug={draft.linkSlug} fixed={begun} onChange={(linkSlug) => set({ linkSlug })} />
                  : <label className="sl-field"><span className="sl-label">Word in the link <span className="optional">optional</span></span><input value={draft.linkSlug} maxLength={40} placeholder={code.toLowerCase()} onChange={(event) => set({ linkSlug: event.target.value })} /></label>)}
              </div>}
            </div>;
          })}</div>
        </fieldset>
      </div>

      <aside className="sale-preview" aria-label="Preview">
        <div className="sale-preview-tabs" role="group" aria-label="Preview">
          <button type="button" aria-pressed={view === "shop"} onClick={() => setView("shop")}>Storefront</button>
          <button type="button" aria-pressed={view === "email"} disabled={!has("email")} onClick={() => setView("email")}>Email</button>
        </div>
        {view === "email" && has("email") ? <div className="sale-mail"><strong>{draft.texts.emailSubject}</strong><p>{draft.texts.emailBody}</p><span>Shop the sale</span></div>
          : <div className={`sale-shop ${fontClass}`} style={shop?.vars as React.CSSProperties}>
            {(has("announcement") || shop?.announcement) && <div className="sale-shop-bar">{has("announcement") ? draft.texts.announcement : shop?.announcement}</div>}
            {has("countdown") && <div className="sale-shop-clock"><Countdown key={draft.endsAt} endsAt={draft.endsAt}><span>{draft.texts.countdownLabel}</span></Countdown></div>}
            <div className="sale-shop-page"><b>{shop?.name}</b><div aria-hidden="true">{(shop?.products ?? []).slice(0, 3).map((product) => product.image
              // eslint-disable-next-line @next/next/no-img-element
              ? <img key={product.id} src={product.image} alt="" /> : <i key={product.id} />)}</div></div>
            {has("popup") && <PopupView preview popup={{
              content: { ...(sale?.popupContent ?? DEFAULT_CONTENT), imagePath: null, productId: null, eyebrow: sale?.popupContent?.eyebrow ?? SALE_EYEBROW, heading: draft.texts.popupHeading, body: draft.texts.popupBody, offer: draft.emailFirst ? "email" : "code", buttonLabel: draft.emailFirst ? "Show me the code" : "Shop the sale", countdown: true },
              endsAt: draft.endsAt, imageUrl: null, code, product: null, buttonHref: "#",
            }} />}
          </div>}
        <p>{view === "email" && has("email") ? "Your logo and unsubscribe link are added when it's sent." : "How the sale looks in this storefront. Nothing here is live until you start it."}</p>
      </aside>
    </div>

    <AlertDialog open={!!confirm} onOpenChange={(open) => !open && !pending && setConfirm(null)}>
      <AlertDialogContent className="confirm-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{confirm === "stop" ? "Stop this sale now?" : confirm === "delete" ? "Delete this draft?" : confirm === "change" ? "Change a sale people were emailed about?" : `Start ${offer} at ${shop?.name}?`}</AlertDialogTitle>
          <AlertDialogDescription>
            {confirm === "stop" ? `${code} stops working and every part comes down straight away. Your own announcement returns. A sale that was stopped can't be started again.`
              : confirm === "delete" ? "Its pop-up, email draft and link go with it. Nothing was shown to shoppers."
              : confirm === "change" ? "The email has already gone out with the old offer and dates. People who open it may expect those."
              : `${upcoming(draft.startsAt) ? `It starts ${saleMoment(draft.startsAt!, draft.timeZone)}` : "It starts now"} and ends ${saleMoment(draft.endsAt, draft.timeZone)}. Goes live: ${draft.parts.filter((part) => part !== "email").map((part) => PARTS[part].label.toLowerCase()).join(", ") || "the code"}.${has("email") ? " The email isn't sent; you review and send it yourself." : ""}`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {confirm === "start" && risky && <label className="sale-risk"><Checkbox checked={accepted} onCheckedChange={(next) => setAccepted(next === true)} /><span>
          {profit!.losses > 0 && <b>{profit!.losses === 1 ? "1 product loses money at this price. " : `${profit!.losses} products lose money at this price. `}</b>}
          {profit!.unknown > 0 && <b>{profit!.unknown === 1 ? "1 product has a cost PodStore doesn't know. " : `${profit!.unknown} products have costs PodStore doesn't know. `}</b>}
          Start it anyway.</span></label>}
        <AlertDialogFooter>
          <AlertDialogCancel className="button secondary" disabled={!!pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction className={`button ${confirm === "stop" || confirm === "delete" ? "danger" : "primary"}`} disabled={!!pending || (confirm === "start" && risky && !accepted)}
            onClick={() => void (confirm === "stop" ? stop() : confirm === "delete" ? remove() : confirm === "change" ? saveDraft() : start())}>
            {pending ? "One moment…" : confirm === "stop" ? "Stop sale" : confirm === "delete" ? "Delete draft" : confirm === "change" ? "Save changes" : "Start sale"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}

const InstallPart = ({ part }: { part: SalePart }) => <InstallAppButton app={part === "popup" ? "popups" : "countdown"} />;

function LinkField({ url, slug, fixed, onChange }: { url: string; slug: string; fixed: boolean; onChange: (slug: string) => void }) {
  const base = url.slice(0, url.lastIndexOf("/") + 1);
  return <div className="sale-link">
    <label className="sl-field"><span className="sl-label">Link</span><span className="sl-slug"><span>{base.replace(/^https?:\/\//, "")}</span><input value={slug} disabled={fixed} maxLength={40} aria-label="Word in the link" onChange={(event) => onChange(event.target.value)} /></span></label>
    <button type="button" className="button secondary small" onClick={async () => { try { await navigator.clipboard.writeText(url); toast.success("Link copied"); } catch { toast.error("Couldn't copy. Select the link instead."); } }}><Copy size={14} />Copy</button>
  </div>;
}

function ProductPicker({ products, chosen, onChange }: { products: SaleShop["products"]; chosen: string[]; onChange: (ids: string[]) => void }) {
  const [query, setQuery] = useState("");
  const shown = products.filter((product) => product.name.toLowerCase().includes(query.trim().toLowerCase()));
  if (!products.length) return <p className="sale-quiet">No published products in this storefront yet.</p>;
  return <div className="sale-picker">
    {products.length > 8 && <input type="search" value={query} placeholder="Search products" aria-label="Search products" onChange={(event) => setQuery(event.target.value)} />}
    <div className="campaign-products">{shown.map((product) => {
      const on = chosen.includes(product.id);
      return <button key={product.id} type="button" className="campaign-product" aria-pressed={on} onClick={() => onChange(on ? chosen.filter((id) => id !== product.id) : [...chosen, product.id])}>
        <span className="campaign-product-thumb">{product.image && // eslint-disable-next-line @next/next/no-img-element
          <img src={product.image} alt="" loading="lazy" />}</span>
        <span className="campaign-product-copy"><strong>{product.name}</strong><small>{product.price === null ? "" : formatMoney(product.price, product.currency)}</small></span>
        {on && <span className="campaign-product-order"><Check size={12} /></span>}
      </button>;
    })}</div>
  </div>;
}

const PROBLEMS = { loss: "Loses money", cost: "Cost not known", delivery: "Delivery cost not known" };
function ProfitTable({ profit, amountOff }: { profit: SaleProfit; amountOff: boolean }) {
  const [all, setAll] = useState(false);
  if (!profit.rows.length) return <p className="sale-quiet">No published products here yet, so there&apos;s nothing to sell.</p>;
  const rows = all ? profit.rows : profit.rows.slice(0, 5), money = (amount: number | null, currency: string) => amount === null ? "—" : formatMoney(amount, currency);
  return <>
    {(profit.losses > 0 || profit.unknown > 0) && <p className="sale-notice"><AlertTriangle size={16} aria-hidden="true" /><span>
      {profit.losses > 0 && `${profit.losses === 1 ? "1 product loses" : `${profit.losses} products lose`} money at this price. `}
      {profit.unknown > 0 && <>{profit.unknown === 1 ? "1 product has" : `${profit.unknown} products have`} a cost PodStore doesn&apos;t know. <Link href="/admin/margins">Add costs in Margins</Link></>}</span></p>}
    <div className="table-scroll"><table className="sale-profit"><thead><tr><th>Product</th><th>Price</th><th>In the sale</th><th>Profit now</th><th>Profit in the sale</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row.productId} className={row.problem ? `is-${row.problem}` : undefined}>
        <td><strong>{row.name}</strong>{(row.option || row.problem) && <small>{[row.option && `Lowest of ${row.options}: ${row.option}`, row.problem && PROBLEMS[row.problem]].filter(Boolean).join(" · ")}</small>}</td>
        <td>{money(row.price, row.currency)}</td><td>{money(row.salePrice, row.currency)}</td><td>{money(row.before, row.currency)}</td>
        <td><b>{money(row.after, row.currency)}</b>{row.bundle && <small>{money(row.bundle.after, row.currency)} on a bundle of {row.bundle.quantity}</small>}</td>
      </tr>)}</tbody></table></div>
    {profit.rows.length > 5 && <button type="button" className="sale-more" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${profit.rows.length} products`}</button>}
    {amountOff && <small className="sale-quiet">The amount comes off the whole order, so this shows the least you&apos;d make: an order with one item.</small>}
  </>;
}
