"use client";
import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowDown, ArrowUp, ArrowUpRight, Check, ChevronDown, CircleAlert, CircleCheck, Clock, Copy, Eye, FileText, Heart, LoaderCircle, Mail, Monitor, MoreHorizontal, Plus, RotateCcw, Send, Settings, ShoppingBag, Smartphone, SquarePen, Store, Trash2, TriangleAlert, UserPlus,
} from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { EmailBodyEditor, type BodyEditorHandle, type Variable } from "@/components/email-body-editor";
import {
  AUTO_PRODUCT, OWN_SHOP, CREDIT_DAYS, describeDelay, describeWait, fillText, formatRevenue, joinDelay, MAX_STEPS, PREVIEW_LIMIT, QUIET_DAYS, SERIES, splitDelay, STEP_TEMPLATES, SUBJECT_LIMIT, templatesFor, templateStep,
  type DelayUnit, type SenderStatus, type SeriesKey, type StepDraft,
} from "@/lib/email-automations-shared";
import type { AutomationView, StepView } from "@/lib/email-automations";
import { ReviewPicker, useUsableReviews } from "@/components/review-picker";

type Option = { value: string; label: string };
export type AutomationsData = {
  shop: string; shops: { id: string; name: string }[]; series: SeriesKey; automation: AutomationView | null;
  /** The ready drafts, for a series nobody has written yet. */
  starter: StepView[];
  /** Opened from the list's switch: go straight to what is left to do. */
  activate?: boolean;
  sender: { name: string; address: string; replyTo: string; postalAddress: string; status: SenderStatus } | null; hasDomain: boolean; service: "off" | "waiting" | "live";
  ownerEmail: string | null; products: Option[]; codes: Option[]; files: Option[];
};
export const SERIES_ICONS = { signup: UserPlus, checkout: ShoppingBag, purchase: Heart, win_back: RotateCcw } as const;
type Tab = "content" | "timing" | "settings" | "preview";
type Requirement = { done: boolean; label: string; detail: string; href?: string; action?: string; step?: string };
const NONE = "__none";

async function call<T = { automation: AutomationView }>(body: Record<string, unknown>, options: { signal?: AbortSignal; keepalive?: boolean } = {}): Promise<T> {
  const response = await fetch("/api/admin/automations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data as T;
}
const drafts = (steps: StepView[] | undefined): StepDraft[] => (steps ?? []).map((s) => ({
  id: s.id, delayMinutes: s.delayMinutes, subject: s.subject, previewText: s.previewText, body: s.body, buttonLabel: s.buttonLabel, buttonUrl: s.buttonUrl, productId: s.productId, discountCode: s.discountCode, fileProductId: s.fileProductId, review: s.review ?? null,
}));

// Going back to this page can show it as it was first loaded; what was saved since then wins.
const recent = new Map<string, AutomationView>();
const newest = (place: string, loaded: AutomationView | null) => {
  const kept = recent.get(place);
  return kept && (!loaded || Date.parse(kept.updatedAt) > Date.parse(loaded.updatedAt)) ? kept : loaded;
};

function Choice({ label, hint, value, options, onChange, empty }: { label: string; hint?: string; value: string; options: Option[]; onChange: (v: string) => void; empty?: string }) {
  const id = useId();
  // A choice that has since gone (an expired code, an unpublished product) still shows, so it can be changed.
  const known = !value || options.some((o) => o.value === value) ? options : [...options, { value, label: `${value} (no longer available)` }];
  const items = empty === undefined ? known : [{ value: NONE, label: empty }, ...known];
  return (
    <div className="wa-field">
      <label htmlFor={id}>{label}</label>
      <Select items={items} value={value || NONE} onValueChange={(v) => { if (v !== null) onChange(v === NONE ? "" : String(v)); }}>
        <SelectTrigger id={id} className="wa-select"><SelectValue /></SelectTrigger>
        <SelectContent>{items.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
      </Select>
      {hint && <small>{hint}</small>}
    </div>
  );
}

function Fold({ title, note, icon, open, onToggle, className = "", children }: { title: string; note?: string; icon?: React.ReactNode; open: boolean; onToggle: () => void; className?: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <section className={`wa-fold ${className}`}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={onToggle}>
        {icon}<span><strong>{title}</strong>{note && <small>{note}</small>}</span><ChevronDown size={17} aria-hidden="true" className="wa-chevron" />
      </button>
      <div id={id} hidden={!open} className="wa-fold-body">{children}</div>
    </section>
  );
}

const SCROLLBAR = "<style>::-webkit-scrollbar{width:5px;height:5px}::-webkit-scrollbar-thumb{border-radius:99px;background:rgb(32 40 60/.16)}::-webkit-scrollbar-thumb:hover{background:rgb(32 40 60/.36)}</style></head>";
/** The email's outline, for the moment before its preview arrives. */
const Skeleton = () => (
  <div className="wa-skeleton" role="status" aria-label="Loading preview">
    <span className="sk is-icon" /><span className="sk is-name" />
    <span className="sk is-title" style={{ width: "92%" }} /><span className="sk is-title" style={{ width: "56%" }} />
    <span className="sk is-gap" style={{ width: "14%" }} />
    <span className="sk is-gap" style={{ width: "96%" }} /><span className="sk" style={{ width: "70%" }} />
    <span className="sk is-gap" style={{ width: "92%" }} /><span className="sk" style={{ width: "82%" }} />
    <span className="sk is-button" />
  </div>
);

/** The email as its readers get it, drawn by the server so it is exactly what is sent. */
function Preview({ shop, series, step, others, senderHref, addressMissing }: { shop: string; series: SeriesKey; step: StepDraft | undefined; others: StepDraft[]; senderHref: string; addressMissing: boolean }) {
  // Every preview drawn on this visit, by the email's exact content, so going back to one is instant.
  const [drawn, setDrawn] = useState<Record<string, string>>({});
  const [last, setLast] = useState<Record<string, string>>({});
  const [phone, setPhone] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);
  const key = step ? JSON.stringify(step) : "", ready = drawn[key];
  // While typing, the previous version of the same email stays up; another email's never does.
  const html = ready ?? (step && last[step.id]) ?? "";
  const typing = !ready && !!html;
  // Once the open email is showing, the others are fetched one at a time, ready for when they're opened.
  const next = ready ? others.map((s) => JSON.stringify(s)).find((k) => !failed.includes(k) && drawn[k] === undefined) ?? "" : key;
  useEffect(() => {
    if (!next) return;
    const control = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const step = JSON.parse(next) as StepDraft, data = await call<{ html: string }>({ action: "preview", shop, series, step }, { signal: control.signal });
        const drawing = data.html.replace("</head>", SCROLLBAR);
        setDrawn((all) => ({ ...Object.fromEntries(Object.entries(all).slice(-30)), [next]: drawing }));
        setLast((all) => ({ ...all, [step.id]: drawing }));
      } catch { if (!control.signal.aborted) setFailed((all) => [...all, next]); }
    }, typing ? 900 : next !== key ? 450 : 0);
    return () => { control.abort(); clearTimeout(timer); };
  }, [shop, series, next, key, typing]);
  return (
    <section className="wa-panel wa-preview" aria-labelledby="wa-preview-title">
      <header>
        <h2 id="wa-preview-title">Live preview</h2>
        <div role="group" aria-label="Preview size">
          <button type="button" aria-pressed={!phone} aria-label="Computer" title="Computer" onClick={() => setPhone(false)}><Monitor size={18} /></button>
          <button type="button" aria-pressed={phone} aria-label="Phone" title="Phone" onClick={() => setPhone(true)}><Smartphone size={18} /></button>
        </div>
      </header>
      <div className={`wa-frame${phone ? " is-phone" : ""}`}>
        {step && html ? <iframe title="Email preview" sandbox="" srcDoc={html} />
          : step && !failed.includes(key) ? <Skeleton />
            : <p>{step ? "The preview couldn't load. Your work is safe; keep editing to try again." : "Your email appears here as you write it."}</p>}
      </div>
      {addressMissing && <Link href={senderHref} className="wa-address"><CircleAlert size={17} aria-hidden="true" />Store postal address required</Link>}
    </section>
  );
}

export function AutomationsView({ data }: { data: AutomationsData }) {
  const router = useRouter();
  const TriggerIcon = SERIES_ICONS[data.series];
  const { series } = data, about = SERIES[series], place = `${data.shop}:${series}`, lower = about.name.toLowerCase();
  const [first] = useState(() => newest(place, data.automation));
  const [saved, setSaved] = useState(first);
  const [steps, setSteps] = useState<StepDraft[]>(() => drafts(first ? first.steps : data.starter));
  const [quietDays, setQuietDays] = useState(first?.quietDays ?? QUIET_DAYS.usual);
  const [stopOnPurchase, setStopOnPurchase] = useState(first?.stopOnPurchase ?? false);
  const [openId, setOpenId] = useState<string | null>((first ? first.steps : data.starter)[0]?.id ?? null);
  const [tab, setTab] = useState<Tab>("content");
  const [folds, setFolds] = useState({ rules: false, button: true });
  const usable = useUsableReviews();
  const [extras, setExtras] = useState<Record<string, boolean>>({});
  const [pending, setPending] = useState<"save" | "switch" | "test" | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const [review, setReview] = useState(!!data.activate && !first?.enabled && series !== "win_back");
  const [ask, setAsk] = useState<{ kind: "remove"; id: string } | { kind: "leave"; shop: string } | { kind: "off" } | null>(null);
  // "0 days" would read back as minutes; remember the unit someone picked while the number is zero.
  const [unit, setUnit] = useState<DelayUnit>("days");
  const key = JSON.stringify([steps, stopOnPurchase, quietDays]);
  const [savedKey, setSavedKey] = useState(key);

  const enabled = saved?.enabled ?? false, dirty = key !== savedKey;
  const at = steps.findIndex((s) => s.id === openId), open = at < 0 ? undefined : steps[at];
  const { sender } = data, ready = sender?.status === "verified";
  const shopName = (data.shops.find((s) => s.id === data.shop)?.name ?? "This shop").replace(/ \(single-product stores\)$/, "");
  const senderHref = `/admin/email-sender?shop=${encodeURIComponent(data.shop)}`;
  const setupHref = sender || data.hasDomain ? senderHref : "/admin/domains";
  const words = (text: string, step: StepDraft) => fillText(text, shopName, step.discountCode);
  const startsAt = (index: number) => steps.slice(0, index).reduce((sum, s) => sum + s.delayMinutes, 0);
  const problemOf = (id: string) => (saved?.steps ?? data.starter).find((v) => v.id === id)?.problem ?? null;
  const sentCount = (id: string) => saved?.steps.find((v) => v.id === id)?.sent ?? 0;
  const clickedCount = (id: string) => saved?.steps.find((v) => v.id === id)?.clicked ?? 0;

  const requirements: Requirement[] = [
    { done: ready, label: sender?.status === "paused" ? "Get this shop sending again" : "Verify this shop's sending domain", detail: ready ? sender!.address : sender?.status === "paused" ? "Sending is paused for this shop." : sender ? `${sender.address} isn't verified yet.` : `${shopName} sends from its own domain, so shoppers recognise it.`, href: setupHref, action: sender?.status === "paused" ? "See why" : sender ? "Finish set-up" : data.hasDomain ? "Set up sender" : "Open Domains" },
    { done: !!sender?.postalAddress, label: "Add the store's postal address", detail: sender?.postalAddress ? sender.postalAddress.split("\n").join(", ") : "Marketing emails must show one by law.", href: setupHref, action: "Add address" },
    { done: data.service === "live", label: "Platform approval", detail: data.service === "live" ? "PodStore is approved to send." : "Our email provider is still approving PodStore. There's nothing for you to do." },
    ...(steps.length ? steps.map((s, i) => { const problem = problemOf(s.id); return { done: !problem, label: `Email ${i + 1}: ${words(s.subject, s) || "No subject yet"}`, detail: problem ?? describeDelay(s.delayMinutes, i === 0, series), step: s.id }; })
      : [{ done: false, label: "Write at least one email", detail: "Start with the drafts we wrote for you." }]),
  ];
  const missing = requirements.filter((r) => !r.done).length;

  // Saving. A draft saves itself a moment after each change; a live series waits for Save changes, so nobody
  // is ever sent half a sentence.
  const busy = useRef<Promise<unknown>>(Promise.resolve());
  const send = async (quiet = false) => {
    // A draft saving itself only hears what may have changed; the first save, and any by hand, reads it all back.
    const short = quiet && !!saved;
    const task = call<{ automation: AutomationView; saved?: { enabled: boolean; updatedAt: string; problems: Record<string, string | null> } }>({ action: "save", shop: data.shop, series, steps, stopOnPurchase, quietDays, quiet: short });
    busy.current = task.catch(() => null);
    const done = await task;
    const automation = done.saved ? {
      ...saved!, enabled: done.saved.enabled, updatedAt: done.saved.updatedAt, stopOnPurchase, quietDays,
      steps: steps.map((s) => ({ ...s, sent: sentCount(s.id), clicked: clickedCount(s.id), problem: done.saved!.problems[s.id] ?? null })),
    } : done.automation;
    recent.set(place, automation); setSaved(automation); setSavedKey(key); setFailure(null);
  };
  const save = async (quiet = false, silent = quiet) => {
    setPending("save");
    try { await send(quiet); if (!silent) toast.success("Changes saved", { description: "Emails sent from now on use them." }); }
    catch (error) { const message = (error as Error).message; setFailure({ key, message }); if (!quiet) toast.error(message); }
    setPending(null);
  };
  const autosave = useRef(save), latest = useRef({ dirty, enabled, steps, stopOnPurchase, quietDays });
  useEffect(() => { autosave.current = save; latest.current = { dirty, enabled, steps, stopOnPurchase, quietDays }; });
  const waiting = dirty && !enabled && !pending && failure?.key !== key;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => void autosave.current(true), 2000);
    return () => clearTimeout(timer);
  }, [waiting, key]);
  // Leaving for another page moments after the last change still saves it.
  useEffect(() => () => {
    const { dirty: unsaved, enabled: live, ...rest } = latest.current;
    if (!unsaved || live) return;
    void busy.current.then(() => call({ action: "save", shop: data.shop, series, ...rest }, { keepalive: true })).then(({ automation }) => recent.set(place, automation)).catch(() => {});
  }, [data.shop, series, place]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const toggle = async (on: boolean) => {
    setPending("switch");
    try {
      if (on && (dirty || !saved)) await send();
      const { automation } = await call({ action: "switch", shop: data.shop, series, enabled: on });
      recent.set(place, automation); setSaved(automation); setReview(false);
      toast.success(on ? `The ${lower} series is live` : `The ${lower} series is off`, { description: on ? "It starts for people from now on." : "Nobody gets another email until you activate it again." });
    } catch (error) { toast.error((error as Error).message); }
    setPending(null);
  };
  const test = async () => {
    setPending("test");
    try { await call({ action: "test", shop: data.shop, series, step: open }); toast.success("Test sent", { description: data.ownerEmail ? `Check ${data.ownerEmail}.` : undefined }); }
    catch (error) { toast.error((error as Error).message); }
    setPending(null);
  };

  // Editing
  const edit = (patch: Partial<StepDraft>) => setSteps((all) => all.map((s) => (s.id === openId ? { ...s, ...patch } : s)));
  const show = (id: string, next: Tab = tab === "preview" ? "preview" : "content") => { setOpenId(id); setTab(next); };
  const add = (name: string) => {
    const step = templateStep(name, crypto.randomUUID(), steps.length ? 2 * 1440 : 0), needs = STEP_TEMPLATES.find((t) => t.key === name)?.needs;
    setSteps((all) => [...all, step]); show(step.id, "content");
    if (needs) setExtras((all) => ({ ...all, [step.id]: true }));
  };
  const start = () => {
    const ready = drafts(data.starter).map((s) => ({ ...s, id: crypto.randomUUID() }));
    setSteps(ready); show(ready[0].id, "content");
  };
  // Win back tells you how many people are waiting, which only the server knows, so it is saved and read back first.
  const openReview = async () => {
    if (series === "win_back" && !enabled && !missing) await save(false, true);
    setReview(true);
  };
  const arrived = useRef(openReview), wanted = !!data.activate && series === "win_back" && !first?.enabled;
  useEffect(() => { if (wanted) void arrived.current(); }, [wanted]);
  const moveTo = (from: number, to: number) => setSteps((all) => { const next = [...all]; next.splice(to, 0, ...next.splice(from, 1)); return next; });
  const duplicate = (index: number) => {
    const copy = { ...steps[index], id: crypto.randomUUID(), delayMinutes: steps[index].delayMinutes || 1440 };
    setSteps((all) => [...all.slice(0, index + 1), copy, ...all.slice(index + 1)]); show(copy.id);
  };
  const remove = (id: string) => {
    const index = steps.findIndex((s) => s.id === id), rest = steps.filter((s) => s.id !== id);
    setSteps(rest);
    if (id === openId) setOpenId(rest[Math.min(index, rest.length - 1)]?.id ?? null);
  };
  const goTo = (shop: string) => router.push(`/admin/automations?shop=${encodeURIComponent(shop)}&series=${series}`);

  // Insert variable puts its text wherever the cursor last was.
  const subject = useRef<HTMLInputElement>(null), preheader = useRef<HTMLInputElement>(null), body = useRef<BodyEditorHandle>(null);
  const target = useRef<"subject" | "previewText" | "body">("subject");
  const insert = (token: string) => {
    if (target.current === "body") { body.current?.insert(token); return; }
    const field = target.current, input = (field === "subject" ? subject : preheader).current;
    if (!input || !open) return;
    const from = input.selectionStart ?? input.value.length, to = input.selectionEnd ?? from;
    edit({ [field]: (input.value.slice(0, from) + token + input.value.slice(to)).slice(0, field === "subject" ? SUBJECT_LIMIT : PREVIEW_LIMIT) });
    requestAnimationFrame(() => { input.focus(); input.setSelectionRange(from + token.length, from + token.length); });
  };
  const variables: Variable[] = [{ token: "{shop}", label: "Shop name", hint: shopName }, { token: "{code}", label: "Discount code", hint: open?.discountCode || "Choose a code for this email first" }];

  const delay = open ? splitDelay(open.delayMinutes) : null, shownUnit = delay?.value ? delay.unit : unit;
  const hasExtras = !!(open && (open.productId || open.discountCode || open.fileProductId || open.review)), extrasOpen = !!open && (extras[open.id] ?? hasExtras);
  const failed = dirty && failure?.key === key ? failure.message : null;
  const status = enabled ? (ready && data.service === "live" ? "Live" : "On hold") : "Draft";
  const banner = sender?.status === "paused" ? "Sending is paused for this shop. You can edit and save this series."
    : data.service !== "live" ? "Sending is awaiting platform approval. You can edit and save this series."
      : !ready ? `${sender ? "This shop's domain isn't verified yet." : `${shopName} needs its own domain to send emails.`} You can edit and save this series.` : null;
  const shownTab = tab === "preview" ? "content" : tab;

  return (
    <div className="wa-page">
      <div className="wa-top">
        <nav className="wa-crumbs" aria-label="Breadcrumb"><Link href={`/admin/automations?shop=${encodeURIComponent(data.shop)}`}>Automations</Link><i aria-hidden="true">/</i><span aria-current="page">{about.name}</span></nav>
        <div className="wa-title">
          <h1>{about.name} series</h1>
          <Select items={data.shops.map((s) => ({ value: s.id, label: s.name }))} value={data.shop} onValueChange={(shop) => {
            if (!shop || shop === data.shop) return;
            if (dirty && (enabled || failed)) setAsk({ kind: "leave", shop: String(shop) }); else goTo(String(shop));
          }}>
            <SelectTrigger className="wa-shop" aria-label="Store"><Store size={17} aria-hidden="true" /><SelectValue /></SelectTrigger>
            <SelectContent>{data.shops.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}</SelectContent>
          </Select>
          <span className={`wa-badge${status === "Live" ? " is-live" : status === "On hold" ? " is-hold" : ""}`}>{status}</span>
          <div className="wa-actions">
            {(saved || steps.length > 0) && <span className={`wa-saved${failed ? " is-failed" : ""}`} role="status">
              {pending === "save" || waiting ? <><LoaderCircle className="spin" size={16} aria-hidden="true" />Saving…</> : failed ? <><CircleAlert size={16} aria-hidden="true" />Not saved</> : dirty ? "Unsaved changes" : <><Check size={17} aria-hidden="true" />{saved ? "Saved" : "Ready to edit"}</>}
            </span>}
            <button type="button" className="button secondary" disabled={!!pending || !ready || !open} title={ready ? undefined : "Tests are sent from this shop's own domain too, so set that up first"} onClick={() => void test()}><Send size={16} aria-hidden="true" />{pending === "test" ? "Sending…" : "Send test"}</button>
            {enabled ? <>
              <button type="button" className="button secondary" disabled={!!pending} onClick={() => setAsk({ kind: "off" })}>Turn off</button>
              <button type="button" className="button primary" disabled={!dirty || !!pending} onClick={() => void save()}>Save changes</button>
            </> : <button type="button" className="button primary" disabled={missing > 0 || !!pending || !!failed} title={missing ? "Finish the activation requirements first" : undefined} onClick={() => void openReview()}>Review and activate</button>}
          </div>
        </div>
        {banner && <div className="wa-banner" role="status"><CircleAlert size={18} aria-hidden="true" /><span>{banner}</span><button type="button" onClick={() => void openReview()}>View requirements</button></div>}
        <p className="wa-from">
          {sender ? <>From <strong>{sender.name}</strong><i aria-hidden="true">·</i><span>{sender.address}</span><Link href={senderHref}>Edit</Link></> : <>No sending address yet<Link href={setupHref}>{data.hasDomain ? "Set up" : "Connect a domain"}</Link></>}
          {saved && saved.active + saved.finished > 0 && <span className="wa-people">{saved.active} partway through<i aria-hidden="true">·</i>{saved.finished} finished<i aria-hidden="true">·</i>{saved.results.clicked} clicked<i aria-hidden="true">·</i>{saved.results.orders} {saved.results.orders === 1 ? "order" : "orders"}{saved.results.orders > 0 && ` (${formatRevenue(saved.results.revenue)})`}</span>}
        </p>
        {failed && <p className="wa-failed" role="alert"><TriangleAlert size={16} aria-hidden="true" /><span>{failed}</span><button type="button" onClick={() => setFailure(null)}>Try again</button></p>}
      </div>

      <div className="wa-grid" data-tab={tab}>
        <section className="wa-panel wa-sequence" aria-labelledby="wa-sequence-title">
          <h2 id="wa-sequence-title">Sequence</h2>
          <ol>
            <li className="wa-trigger"><TriggerIcon size={21} aria-hidden="true" /><span><strong>{about.start}</strong><small>{about.who}</small></span></li>
            {series === "win_back" && <li className="wa-quiet"><label htmlFor="wa-quiet-days">Days without an order</label>
              <input id="wa-quiet-days" type="number" min={QUIET_DAYS.min} max={QUIET_DAYS.max} value={quietDays || ""} onChange={(e) => setQuietDays(Math.round(Number(e.target.value)) || 0)} />
              <small>{quietDays < QUIET_DAYS.min || quietDays > QUIET_DAYS.max ? `Choose between ${QUIET_DAYS.min} and ${QUIET_DAYS.max} days.` : "People who never ordered count from the day they agreed to your emails."}</small></li>}
            {steps.map((s, i) => {
              const { wait, day } = describeWait(s.delayMinutes, startsAt(i)), problem = problemOf(s.id), sent = sentCount(s.id);
              return (
                <li key={s.id} className={`wa-step${s.id === openId ? " is-open" : ""}`}>
                  <button type="button" className="wa-step-main" aria-current={s.id === openId ? "true" : undefined} onClick={() => { show(s.id); if (window.matchMedia("(max-width: 820px)").matches) document.getElementById("wa-editor")?.scrollIntoView({ behavior: "smooth" }); }}>
                    <Mail size={19} aria-hidden="true" />
                    <span>
                      <small>Email {i + 1}{sent ? ` · ${sent} sent · ${clickedCount(s.id)} clicked` : ""}</small>
                      <strong>{words(s.subject, s) || "No subject yet"}</strong>
                      <span className="wa-when"><Clock size={14} aria-hidden="true" />{wait}{day > 0 && ` · Day ${day}`}</span>
                      {problem && <span className="wa-problem"><TriangleAlert size={13} aria-hidden="true" />{problem}</span>}
                    </span>
                  </button>
                  <DropdownMenu>
                    <DropdownMenuTrigger className="wa-more" aria-label={`Options for email ${i + 1}`}><MoreHorizontal size={18} aria-hidden="true" /></DropdownMenuTrigger>
                    <DropdownMenuContent className="wa-menu" align="end">
                      <DropdownMenuItem disabled={i === 0} onClick={() => moveTo(i, i - 1)}><ArrowUp />Move up</DropdownMenuItem>
                      <DropdownMenuItem disabled={i === steps.length - 1} onClick={() => moveTo(i, i + 1)}><ArrowDown />Move down</DropdownMenuItem>
                      <DropdownMenuItem disabled={steps.length >= MAX_STEPS} onClick={() => duplicate(i)}><Copy />Duplicate</DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onClick={() => setAsk({ kind: "remove", id: s.id })}><Trash2 />Remove</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              );
            })}
            <li className="wa-add">
              <DropdownMenu>
                <DropdownMenuTrigger disabled={steps.length >= MAX_STEPS}><Plus size={17} aria-hidden="true" />{steps.length >= MAX_STEPS ? `Up to ${MAX_STEPS} emails` : "Add email"}</DropdownMenuTrigger>
                <DropdownMenuContent className="wa-menu is-wide">
                  {templatesFor(series).map((t) => <DropdownMenuItem key={t.key} onClick={() => add(t.key)}><span><strong>{t.name}</strong><small>{t.hint}</small></span></DropdownMenuItem>)}
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          </ol>
          <Fold className="wa-rules" title="Who gets it, and when it stops" note={about.alwaysStops || stopOnPurchase ? "Stops on unsubscribe and on purchase" : "Stops on unsubscribe"} open={folds.rules} onToggle={() => setFolds((f) => ({ ...f, rules: !f.rules }))}>
            <ul>
              {about.notes.map((note) => <li key={note}>{note}</li>)}
              {about.alwaysStops && <li>It stops as soon as they buy.</li>}
              <li>It stops straight away when they unsubscribe, an email bounces, or they report one as spam.</li>
              <li>Nobody gets more than one marketing email in 24 hours from {shopName}, campaigns included. An email that has to wait goes out the next day.</li>
              <li>Orders count when they&apos;re placed within {CREDIT_DAYS} days of clicking one of these emails.</li>
            </ul>
            {!about.alwaysStops && <label><span>Stop when they buy from this store{series === "purchase" ? " again" : ""}</span><Switch checked={stopOnPurchase} onCheckedChange={setStopOnPurchase} aria-label={`Stop when they buy from this store${series === "purchase" ? " again" : ""}`} /></label>}
          </Fold>
        </section>

        <section id="wa-editor" className="wa-panel wa-editor" aria-label={open ? `Email ${at + 1}` : "Email editor"}>
          {!open || !delay ? (
            <div className="wa-empty"><Mail size={26} aria-hidden="true" /><h2>No emails yet</h2><p>Start with the drafts we wrote for you, or write your own from scratch.</p>
              <div><button type="button" className="button primary" onClick={start}>Use the drafts</button><button type="button" className="button secondary" onClick={() => add(templatesFor(series)[0].key)}>Start with one</button></div>
            </div>
          ) : <>
            <div className="wa-tabs" role="group" aria-label="Email settings">
              {([["content", "Content", SquarePen], ["timing", "Timing", Clock], ["settings", "Settings", Settings], ["preview", "Preview", Eye]] as const).map(([name, label, Icon]) =>
                <button key={name} type="button" data-name={name} aria-pressed={tab === name} onClick={() => setTab(name)}><Icon size={17} aria-hidden="true" />{label}</button>)}
            </div>
            <div className="wa-scroll" key={open.id}>
              <h2>Email {at + 1}</h2>
              <div hidden={shownTab !== "content"} className="wa-form">
                <div className="wa-field">
                  <div className="wa-label"><label htmlFor="wa-subject">Subject</label>
                    <DropdownMenu>
                      <DropdownMenuTrigger className="wa-insert">Insert variable<ChevronDown size={14} aria-hidden="true" /></DropdownMenuTrigger>
                      <DropdownMenuContent className="wa-menu" align="end" finalFocus={() => document.getElementById({ subject: "wa-subject", previewText: "wa-preheader", body: "wa-body" }[target.current])}>{variables.map((v) => <DropdownMenuItem key={v.token} onClick={() => insert(v.token)}><span><strong>{v.label}</strong><small>{v.hint}</small></span></DropdownMenuItem>)}</DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  <input ref={subject} id="wa-subject" value={open.subject} maxLength={SUBJECT_LIMIT} onFocus={() => { target.current = "subject"; }} onChange={(e) => edit({ subject: e.target.value })} />
                </div>
                <div className="wa-field"><label htmlFor="wa-preheader">Preview text</label>
                  <input ref={preheader} id="wa-preheader" value={open.previewText} maxLength={PREVIEW_LIMIT} placeholder="Shown after the subject in the inbox" onFocus={() => { target.current = "previewText"; }} onChange={(e) => edit({ previewText: e.target.value })} /></div>
                <div className="wa-field"><span className="wa-label-text" id="wa-body-label">Body</span>
                  <EmailBodyEditor ref={body} value={open.body} onChange={(text) => edit({ body: text })} onFocus={() => { target.current = "body"; }} variables={variables} labelledBy="wa-body-label" /></div>
                <Fold className="wa-button" title="Button" open={folds.button} onToggle={() => setFolds((f) => ({ ...f, button: !f.button }))}>
                  <div className="wa-pair">
                    <div className="wa-field"><label htmlFor="wa-button-text">Button text</label><input id="wa-button-text" value={open.buttonLabel} maxLength={40} placeholder="Visit the shop" onChange={(e) => edit({ buttonLabel: e.target.value })} /></div>
                    <div className="wa-field"><label htmlFor="wa-button-link">Link</label><input id="wa-button-link" type="url" value={open.buttonUrl} maxLength={500} placeholder="https://" onChange={(e) => edit({ buttonUrl: e.target.value })} /></div>
                  </div>
                </Fold>
                <Fold className="wa-extras" title="Add product, review, discount or download" icon={<Plus size={17} aria-hidden="true" />} open={extrasOpen} onToggle={() => setExtras((all) => ({ ...all, [open.id]: !extrasOpen }))}>
                  <Choice label="Product" value={open.productId} options={[{ value: AUTO_PRODUCT, label: "Chosen for each person" }, ...data.products]} empty="None" onChange={(productId) => edit({ productId })}
                    hint={open.productId === AUTO_PRODUCT ? "Up to three products they haven't bought: ones you linked to their last order first, then the same collection, then the rest of the shop." : "Shown with its photo and price."} />
                  <ReviewPicker usable={usable} allowed={(review) => (review.storefrontId ?? OWN_SHOP) === data.shop} value={open.review ?? null} onChange={(review) => edit({ review })} />
                  <Choice label="Discount code" value={open.discountCode} options={data.codes} empty="None" onChange={(discountCode) => edit({ discountCode })} hint={data.codes.length ? undefined : "Only codes that work in this store show here. Create one under Sales and codes."} />
                  <Choice label="File to download" value={open.fileProductId} options={data.files} empty="None" onChange={(fileProductId) => edit({ fileProductId })} hint={data.files.length ? "Free for these subscribers, through a private link." : "Upload a digital product to give its file away."} />
                </Fold>
              </div>
              {shownTab === "timing" && <div className="wa-form">
                <div className="wa-field"><span className="wa-label-text">{at ? `Wait after Email ${at}` : `Wait after ${about.from}`}</span>
                  <div className="wa-quick" role="group" aria-label="Common waits">
                    {([[0, "Immediately"], [60, "1 hour"], [1440, "1 day"], [2880, "2 days"], [4320, "3 days"], [10080, "1 week"]] as const).map(([minutes, label]) =>
                      <button key={minutes} type="button" aria-pressed={open.delayMinutes === minutes} onClick={() => edit({ delayMinutes: minutes })}>{label}</button>)}
                  </div></div>
                <div className="wa-pair is-even">
                  <div className="wa-field"><label htmlFor="wa-wait">Or choose your own</label><input id="wa-wait" type="number" min={0} max={shownUnit === "days" ? 90 : 1000} value={delay.value} onChange={(e) => edit({ delayMinutes: joinDelay(Number(e.target.value) || 0, shownUnit) })} /></div>
                  <Choice label="Unit" value={shownUnit} options={[{ value: "minutes", label: "Minutes" }, { value: "hours", label: "Hours" }, { value: "days", label: "Days" }]}
                    onChange={(v) => { setUnit(v as DelayUnit); edit({ delayMinutes: joinDelay(delay.value, v as DelayUnit) }); }} />
                </div>
                <p className="wa-summary"><Clock size={17} aria-hidden="true" /><span><strong>{describeDelay(open.delayMinutes, at === 0, series)}</strong>{describeWait(open.delayMinutes, startsAt(at)).day > 0 ? `Goes out on day ${describeWait(open.delayMinutes, startsAt(at)).day} for each person, counted from when ${about.from}.` : `Goes out the same day ${about.from}. Emails leave within a few minutes of their time.`}</span></p>
              </div>}
              {shownTab === "settings" && <div className="wa-form">
                <Choice label="Position in the series" value={String(at)} options={steps.map((_, i) => ({ value: String(i), label: i === 0 ? "First" : i === steps.length - 1 ? `Last (email ${i + 1})` : `Email ${i + 1}` }))} onChange={(v) => moveTo(at, Number(v))} />
                <div className="wa-field"><div className="wa-label"><span className="wa-label-text">Sender</span><Link href={setupHref}>{sender ? "Edit sender" : "Set up sender"}</Link></div>
                  <dl><dt>From</dt><dd>{sender ? `${sender.name} <${sender.address}>` : "Not set up yet"}</dd><dt>Replies go to</dt><dd>{sender?.replyTo ?? "Not set up yet"}</dd><dt>Postal address</dt><dd>{sender?.postalAddress ?? "Not set up yet"}</dd><dt>Sent so far</dt><dd>{sentCount(open.id)}</dd></dl>
                  <small>The sender applies to every email from this store.</small></div>
                <div className="wa-manage"><button type="button" className="button secondary" disabled={steps.length >= MAX_STEPS} onClick={() => duplicate(at)}><Copy size={15} aria-hidden="true" />Duplicate email</button><button type="button" className="button secondary app-remove" onClick={() => setAsk({ kind: "remove", id: open.id })}><Trash2 size={15} aria-hidden="true" />Remove email</button></div>
              </div>}
            </div>
          </>}
        </section>

        <Preview shop={data.shop} series={series} step={open} others={steps} senderHref={setupHref} addressMissing={!sender?.postalAddress} />
      </div>

      <footer className="wa-foot">
        <span><FileText size={18} aria-hidden="true" />{enabled ? "This series is on, so changes only take effect when you save them" : "Draft changes save automatically"}</span>
        {missing ? <button type="button" onClick={() => setReview(true)}>{missing} activation {missing === 1 ? "requirement" : "requirements"}<ArrowUpRight size={17} aria-hidden="true" /></button>
          : !enabled && <span className="is-ready"><CircleCheck size={18} aria-hidden="true" />Ready to activate</span>}
      </footer>

      <Dialog open={review} onOpenChange={setReview}>
        <DialogContent className="wa-review">
          <DialogTitle>{missing ? "Before this series can go out" : "Review and activate"}</DialogTitle>
          <DialogDescription>{missing ? `${missing} of ${requirements.length} still to do. Everything you write is kept in the meantime.` : `${steps.length === 1 ? "This email goes" : `These ${steps.length} emails go`} to people it starts for from now on. ${about.who}${saved?.due ? ` ${saved.due >= 1000 ? "1,000 or more people have" : saved.due === 1 ? "1 person has" : `${saved.due} people have`} already gone ${quietDays} days without an order, so they are written to first, within your daily sending limit.` : series === "win_back" && saved ? " Nobody has been quiet that long yet." : ""}`}</DialogDescription>
          <ul>{requirements.map((r) => (
            <li key={r.step ?? r.label} className={r.done ? "is-done" : ""}>
              {r.done ? <CircleCheck size={19} aria-label="Done" /> : <CircleAlert size={19} aria-label="To do" />}
              <span><strong>{r.label}</strong><small>{r.detail}</small></span>
              {!r.done && r.href && <Link href={r.href}>{r.action}</Link>}
              {!r.done && r.step && <button type="button" onClick={() => { show(r.step!, "content"); setReview(false); }}>Fix</button>}
            </li>
          ))}</ul>
          <div className="wa-review-foot">
            <button type="button" className="button secondary" onClick={() => setReview(false)}>{missing ? "Close" : "Not yet"}</button>
            {!missing && !enabled && <button type="button" className="button primary" disabled={!!pending} onClick={() => void toggle(true)}>{pending === "switch" ? "Activating…" : "Activate series"}</button>}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!ask} onOpenChange={(isOpen) => !isOpen && setAsk(null)}>
        <AlertDialogContent className="confirm-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>{ask?.kind === "remove" ? "Remove this email?" : ask?.kind === "leave" ? "Leave without saving?" : `Turn the ${lower} series off?`}</AlertDialogTitle>
            <AlertDialogDescription>{ask?.kind === "remove" ? `${enabled ? "It goes when you save your changes." : "Its text can't be brought back."} People who already had it aren't affected.`
              : ask?.kind === "leave" ? `Your changes to ${shopName}'s series haven't been saved.` : "Nobody gets another email until you activate it again. Anyone partway through carries on from where they were."}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="button secondary">Cancel</AlertDialogCancel>
            <AlertDialogAction className="button danger" onClick={() => {
              if (ask?.kind === "remove") remove(ask.id);
              if (ask?.kind === "leave") goTo(ask.shop);
              if (ask?.kind === "off") void toggle(false);
              setAsk(null);
            }}>{ask?.kind === "remove" ? "Remove email" : ask?.kind === "leave" ? "Leave" : "Turn off"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
