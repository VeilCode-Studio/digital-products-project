"use client";
import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, AtSign, Clock, LoaderCircle, Mail, Monitor, Plus, Send, Smartphone, Trash2, TriangleAlert, UserPlus } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  describeDelay, joinDelay, MAX_STEPS, splitDelay, STARTER_SERIES, STEP_TEMPLATES, templateStep, type DelayUnit, type SenderStatus, type StepDraft,
} from "@/lib/email-automations-shared";
import type { AutomationView, StepView } from "@/lib/email-automations";

type Option = { value: string; label: string };
export type AutomationsData = {
  shop: string; shops: { id: string; name: string }[]; automation: AutomationView | null;
  sender: { address: string; status: SenderStatus } | null; hasDomain: boolean; service: "off" | "waiting" | "live";
  ownerEmail: string | null; products: Option[]; codes: Option[]; files: Option[];
};
const NONE = "__none";

async function call<T = { automation: AutomationView }>(body: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const response = await fetch("/api/admin/automations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data as T;
}
const drafts = (steps: StepView[] | undefined): StepDraft[] => (steps ?? []).map((s) => ({
  id: s.id, delayMinutes: s.delayMinutes, subject: s.subject, body: s.body, buttonLabel: s.buttonLabel, buttonUrl: s.buttonUrl, productId: s.productId, discountCode: s.discountCode, fileProductId: s.fileProductId,
}));

function Choice({ label, hint, value, options, onChange, empty }: { label: string; hint?: string; value: string; options: Option[]; onChange: (v: string) => void; empty?: string }) {
  const id = useId();
  // A choice that has since gone (an expired code, an unpublished product) still shows, so it can be changed.
  const known = !value || options.some((o) => o.value === value) ? options : [...options, { value, label: `${value} (no longer available)` }];
  const items = empty === undefined ? known : [{ value: NONE, label: empty }, ...known];
  return (
    <div className="sl-field">
      <label className="sl-label" htmlFor={id}>{label}</label>
      <Select items={items} value={value || NONE} onValueChange={(v) => { if (v !== null) onChange(v === NONE ? "" : String(v)); }}>
        <SelectTrigger id={id} className="ea-select"><SelectValue /></SelectTrigger>
        <SelectContent>{items.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
      </Select>
      {hint && <small className="sl-hint">{hint}</small>}
    </div>
  );
}

/** The email as its readers get it, drawn by the server so it is exactly what is sent. */
function Preview({ shop, step }: { shop: string; step: StepDraft }) {
  const [html, setHtml] = useState("");
  const [phone, setPhone] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const key = JSON.stringify(step);
  const first = useRef(true);
  useEffect(() => {
    const control = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const data = await call<{ html: string }>({ action: "preview", shop, step: JSON.parse(key) }, control.signal);
        setHtml(data.html); setState("ready");
      } catch { if (!control.signal.aborted) setState("failed"); }
    }, first.current ? 0 : 500);
    first.current = false;
    return () => { control.abort(); clearTimeout(timer); };
  }, [shop, key]);
  return (
    <div className="ea-preview">
      <div className="ea-preview-bar">
        <span>Preview</span>
        <div role="group" aria-label="Preview size">
          <button type="button" aria-pressed={!phone} aria-label="Computer" onClick={() => setPhone(false)}><Monitor size={16} /></button>
          <button type="button" aria-pressed={phone} aria-label="Phone" onClick={() => setPhone(true)}><Smartphone size={16} /></button>
        </div>
      </div>
      <div className={`ea-frame${phone ? " is-phone" : ""}`}>
        {html ? <iframe title="Email preview" sandbox="" srcDoc={html} />
          : <p className="muted">{state === "failed" ? "The preview couldn't load. Your work is safe; keep editing to try again." : "Loading preview…"}</p>}
      </div>
    </div>
  );
}

export function AutomationsView({ data }: { data: AutomationsData }) {
  const router = useRouter();
  const [saved, setSaved] = useState(data.automation);
  const [steps, setSteps] = useState<StepDraft[]>(() => drafts(data.automation?.steps));
  const [stopOnPurchase, setStopOnPurchase] = useState(data.automation?.stopOnPurchase ?? false);
  const [openId, setOpenId] = useState<string | null>(data.automation?.steps[0]?.id ?? null);
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [ask, setAsk] = useState<{ kind: "remove"; id: string } | { kind: "leave"; shop: string } | { kind: "on" } | null>(null);
  const enabled = saved?.enabled ?? false;
  const dirty = JSON.stringify([steps, stopOnPurchase]) !== JSON.stringify([drafts(saved?.steps), saved?.stopOnPurchase ?? false]);
  const at = steps.findIndex((s) => s.id === openId), open = steps[at];
  const ready = data.sender?.status === "verified";
  const shopName = (data.shops.find((s) => s.id === data.shop)?.name ?? "This shop").replace(/ \(single-product stores\)$/, "");

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const edit = (patch: Partial<StepDraft>) => setSteps((all) => all.map((s) => (s.id === openId ? { ...s, ...patch } : s)));
  const add = (key: string) => {
    const step = templateStep(key, crypto.randomUUID(), steps.length ? 2 * 1440 : 0);
    setSteps((all) => [...all, step]); setOpenId(step.id); setAdding(false);
  };
  const start = () => {
    const series = STARTER_SERIES.map(([key, delay]) => templateStep(key, crypto.randomUUID(), delay));
    setSteps(series); setOpenId(series[0].id);
  };
  const move = (index: number, by: -1 | 1) => setSteps((all) => { const next = [...all]; [next[index], next[index + by]] = [next[index + by], next[index]]; return next; });
  const remove = (id: string) => {
    const index = steps.findIndex((s) => s.id === id), rest = steps.filter((s) => s.id !== id);
    setSteps(rest);
    if (id === openId) setOpenId(rest[Math.min(index, rest.length - 1)]?.id ?? null);
  };
  const accept = (view: AutomationView) => { setSaved(view); setSteps(drafts(view.steps)); setStopOnPurchase(view.stopOnPurchase); };
  const run = async (name: string, task: () => Promise<void>) => {
    setPending(name); setError("");
    try { await task(); } catch (failure) { setError((failure as Error).message); toast.error((failure as Error).message); }
    setPending(null);
  };
  const save = async () => accept((await call({ action: "save", shop: data.shop, steps, stopOnPurchase })).automation);
  const toggle = (on: boolean) => run("switch", async () => {
    if (on && dirty) await save();
    const { automation } = await call({ action: "switch", shop: data.shop, enabled: on });
    // Unsaved edits stay on screen when switching off.
    if (on) accept(automation); else setSaved(automation);
    toast.success(on ? "The welcome series is on" : "The welcome series is off", { description: on ? "New subscribers get it from now on." : "Nobody gets another email until you switch it back on." });
  });
  const goTo = (shop: string) => router.push(`/admin/automations?shop=${encodeURIComponent(shop)}`);
  const delay = open ? splitDelay(open.delayMinutes) : null;
  // "0 days" would read back as minutes; remember the unit someone picked while the number is zero.
  const [unit, setUnit] = useState<DelayUnit>("days");
  const shownUnit = delay?.value ? delay.unit : unit;

  return <>
    {data.shops.length > 1 && (
      <div className="ea-shop"><Choice label="Shop" value={data.shop} options={data.shops.map((s) => ({ value: s.id, label: s.name }))} onChange={(shop) => { if (shop !== data.shop) { if (dirty) setAsk({ kind: "leave", shop }); else goTo(shop); } }} /></div>
    )}

    <div className={`campaign-audience ea-sender${ready ? "" : " is-missing"}`}>
      <span><AtSign size={18} aria-hidden="true" /></span>
      {ready ? <p>Sent from <strong>{data.sender!.address}</strong>. <Link href="/admin/email-sender">Change sender details</Link></p>
        : data.sender ? <p><strong>{data.sender.status === "paused" ? "Sending is paused for this shop." : "This shop's domain isn't verified yet."}</strong> You can write your emails now. <Link href="/admin/email-sender">{data.sender.status === "paused" ? "See why" : "Finish set-up"}</Link></p>
          : <p><strong>{shopName} needs its own domain to send emails.</strong> Shoppers then recognise the sender, and your reputation stays your own. You can write your emails now and switch them on later. <Link href={data.hasDomain ? "/admin/email-sender" : "/admin/domains"}>{data.hasDomain ? "Set up Email senders" : "Open Domains"}</Link></p>}
    </div>
    {data.service !== "live" && <p className="ea-note" role="status">Sending is still being approved for PodStore. Write and save your series now, and switch it on as soon as that&apos;s done.</p>}

    <section className="workspace-panel form-panel ea-series" aria-labelledby="ea-title">
      <div className="ea-head">
        <div>
          <h2 id="ea-title">Welcome series</h2>
          <p>Sent to each person once, starting when they confirm they want {shopName}&apos;s emails.</p>
        </div>
        <label className="ea-switch"><span>{enabled ? "On" : "Off"}</span>
          <Switch checked={enabled} disabled={!!pending || (!enabled && !steps.length)} onCheckedChange={(on) => { if (on) setAsk({ kind: "on" }); else void toggle(false); }} aria-label="Welcome series" />
        </label>
      </div>
      {saved && (saved.active > 0 || saved.finished > 0) && <p className="ea-stats"><strong>{saved.active}</strong> partway through <span aria-hidden="true">·</span> <strong>{saved.finished}</strong> finished</p>}

      {!steps.length ? (
        <div className="empty-state"><Mail size={28} aria-hidden="true" /><h3>Say hello to new subscribers.</h3><p>Start with three emails you can edit, or write your own from scratch.</p>
          <div className="campaign-actions ea-start"><button type="button" className="button primary" onClick={start}>Start with three emails</button><button type="button" className="button secondary" onClick={() => add("welcome")}>Start with one</button></div>
        </div>
      ) : (
        <div className="ea-grid">
          <div>
            <ol className="ea-timeline">
              <li className="ea-trigger"><span className="ea-dot"><UserPlus size={15} aria-hidden="true" /></span><strong>Someone confirms their sign-up</strong></li>
              {steps.map((s, i) => {
                const info = saved?.steps.find((v) => v.id === s.id);
                return (
                  <li key={s.id}>
                    <span className="ea-delay"><Clock size={13} aria-hidden="true" />{describeDelay(s.delayMinutes, i === 0)}</span>
                    <div className={`ea-step${s.id === openId ? " is-open" : ""}`}>
                      <button type="button" className="ea-step-main" aria-current={s.id === openId} onClick={() => setOpenId(s.id)}>
                        <small>Email {i + 1}{info?.sent ? ` · ${info.sent} sent` : ""}</small>
                        <strong>{(s.subject || "No subject yet").replaceAll("{shop}", shopName).replaceAll("{code}", s.discountCode)}</strong>
                        {info?.problem && <span className="ea-problem"><TriangleAlert size={13} aria-hidden="true" />{info.problem}</span>}
                      </button>
                      <span className="ea-step-tools">
                        <button type="button" className="sl-icon" aria-label={`Move email ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={15} /></button>
                        <button type="button" className="sl-icon" aria-label={`Move email ${i + 1} down`} disabled={i === steps.length - 1} onClick={() => move(i, 1)}><ArrowDown size={15} /></button>
                        <button type="button" className="sl-icon" aria-label={`Remove email ${i + 1}`} onClick={() => setAsk({ kind: "remove", id: s.id })}><Trash2 size={15} /></button>
                      </span>
                    </div>
                  </li>
                );
              })}
            </ol>
            {steps.length < MAX_STEPS && <button type="button" className="button secondary ea-add" aria-expanded={adding} onClick={() => setAdding((v) => !v)}><Plus size={15} />Add an email</button>}
            {adding && steps.length < MAX_STEPS && <div className="ea-templates" role="group" aria-label="Start from">
              {STEP_TEMPLATES.map((t) => <button key={t.key} type="button" onClick={() => add(t.key)}><strong>{t.name}</strong><small>{t.hint}</small></button>)}
            </div>}
            <label className="campaign-buyers"><input type="checkbox" checked={stopOnPurchase} onChange={(e) => setStopOnPurchase(e.target.checked)} /><span>Stop when someone buys from this shop</span></label>
          </div>

          {open && delay && <div className="ea-editor">
            <h3>Email {at + 1}</h3>
            <div className="sl-grid">
              <label className="sl-field"><span className="sl-label">Wait</span><input type="number" min={0} max={shownUnit === "days" ? 90 : 1000} value={delay.value} onChange={(e) => edit({ delayMinutes: joinDelay(Number(e.target.value) || 0, shownUnit) })} /></label>
              <Choice label={at ? "After the previous email" : "After they confirm"} value={shownUnit} options={[{ value: "minutes", label: "Minutes" }, { value: "hours", label: "Hours" }, { value: "days", label: "Days" }]}
                onChange={(v) => { setUnit(v as DelayUnit); edit({ delayMinutes: joinDelay(delay.value, v as DelayUnit) }); }} />
              <label className="sl-field sl-wide"><span className="sl-label">Subject</span><input value={open.subject} maxLength={150} onChange={(e) => edit({ subject: e.target.value })} /></label>
              <label className="sl-field sl-wide"><span className="sl-label">Email</span><textarea className="campaign-body" rows={9} maxLength={10000} value={open.body} onChange={(e) => edit({ body: e.target.value })} />
                <small className="sl-hint">Leave a blank line between paragraphs. {"{shop}"} becomes your shop&apos;s name{open.discountCode && <> and {"{code}"} the discount code</>}.</small></label>
              <Choice label="Discount code" value={open.discountCode} options={data.codes} empty="None" onChange={(discountCode) => edit({ discountCode })} hint={data.codes.length ? undefined : "Create one under Discount codes."} />
              <Choice label="Product" value={open.productId} options={data.products} empty="None" onChange={(productId) => edit({ productId })} hint="Shown with its photo and price." />
              <Choice label="File to download" value={open.fileProductId} options={data.files} empty="None" onChange={(fileProductId) => edit({ fileProductId })} hint={data.files.length ? "Free for these subscribers, through a private link." : "Upload a digital product to give its file away."} />
              <span className="ea-gap" aria-hidden="true" />
              <label className="sl-field"><span className="sl-label">Button text <span className="optional">optional</span></span><input value={open.buttonLabel} maxLength={40} placeholder="Visit the shop" onChange={(e) => edit({ buttonLabel: e.target.value })} /></label>
              <label className="sl-field"><span className="sl-label">Button link <span className="optional">optional</span></span><input type="url" value={open.buttonUrl} maxLength={500} placeholder="https://" onChange={(e) => edit({ buttonUrl: e.target.value })} /></label>
            </div>
            <div className="campaign-actions"><button type="button" className="button secondary" disabled={!!pending || !ready} title={ready ? undefined : "Tests are sent from this shop's own domain too"} onClick={() => run("test", async () => {
              await call({ action: "test", shop: data.shop, step: open });
              toast.success("Test sent", { description: data.ownerEmail ? `Check ${data.ownerEmail}.` : undefined });
            })}><Send size={15} />{pending === "test" ? "Sending test…" : "Send me a test"}</button></div>
            <Preview key={open.id} shop={data.shop} step={open} />
          </div>}
        </div>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
      {(steps.length > 0 || saved) && <div className="ea-save">
        <span aria-live="polite">{dirty ? "Unsaved changes" : "All changes saved"}</span>
        <button type="button" className="button primary" disabled={!dirty || !!pending} onClick={() => run("save", async () => { await save(); toast.success("Series saved"); })}>{pending === "save" && <LoaderCircle className="spin" size={15} />}{pending === "save" ? "Saving…" : "Save series"}</button>
      </div>}
    </section>

    <AlertDialog open={!!ask} onOpenChange={(isOpen) => !isOpen && setAsk(null)}>
      <AlertDialogContent className="confirm-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle>{ask?.kind === "remove" ? "Remove this email?" : ask?.kind === "leave" ? "Leave without saving?" : "Switch the welcome series on?"}</AlertDialogTitle>
          <AlertDialogDescription>{ask?.kind === "remove" ? "It goes when you save the series. People who already had it aren't affected."
            : ask?.kind === "leave" ? `Your changes to ${shopName}'s series haven't been saved.`
              : `${steps.length === 1 ? "The email goes" : `These ${steps.length} emails go`} to everyone who signs up from now on. People already on your list don't get ${steps.length === 1 ? "it" : "them"}.`}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="button secondary">Cancel</AlertDialogCancel>
          <AlertDialogAction className={`button ${ask?.kind === "on" ? "primary" : "danger"}`} onClick={() => {
            if (ask?.kind === "remove") remove(ask.id);
            if (ask?.kind === "leave") goTo(ask.shop);
            if (ask?.kind === "on") void toggle(true);
            setAsk(null);
          }}>{ask?.kind === "remove" ? "Remove email" : ask?.kind === "leave" ? "Leave" : dirty ? "Save and switch on" : "Switch on"}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>;
}
