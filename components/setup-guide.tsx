"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { ArrowRight, ArrowUpRight, Check, CheckCircle2, CreditCard, FileText, Globe, Package, Rocket, Sparkles, Store, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { StoreModeChoice } from "./catalog/store-mode-choice";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { monaSans } from "@/app/studio-fonts";
import { SettingsForm } from "@/components/settings-form";
import { PaymentSettings } from "@/components/payment-settings";
import { callChecklist } from "@/components/checklist/call-checklist";
import { StepActions, StepMark } from "@/components/checklist/step-row";
import { LaunchPanel } from "@/components/launch/launch-panel";
import { GROUP_LABELS, isOpen, KIND_LABELS, OLD_TICKS_KEY, type ChecklistStep, type StoreChecklist } from "@/lib/checklist-shared";
import { settled, STAGE_LABELS } from "@/lib/domain-stage";
import type { DomainState } from "@/lib/domain-types";
import type { SetupState } from "@/lib/merchant-setup";
import "@/components/checklist/checklist.css";

/** The launch panel's steps share one place in the menu, because the panel shows them together. */
const SALE = "sale";
const placeOf = (step: ChecklistStep | null | undefined) => (step ? step.group === "sale" ? SALE : step.id : "publish");

export function SetupGuide({ setup, initialStore, initialStep, oldTicks = false }: {
  setup: SetupState; initialStore?: string; initialStep?: string;
  /** This account used the old go-live page, whose ticks stayed in the browser. */
  oldTicks?: boolean;
}) {
  const router = useRouter();
  const [storeId, setStoreId] = useState(initialStore ?? setup.lists[0].id);
  const list = setup.lists.find((entry) => entry.id === storeId) ?? setup.lists[0];
  const known = (at: string | undefined) => at === SALE || list.steps.some((step) => step.id === at && step.group !== "sale");
  const [chosen, setChosen] = useState<string | null>(initialStep ?? null);
  const at = chosen && known(chosen) ? chosen : placeOf(list.next);
  const step = list.steps.find((entry) => entry.id === at), sale = list.steps.filter((entry) => entry.group === "sale");
  const [pending, setPending] = useState(false), [error, setError] = useState("");

  useEffect(() => {
    if (!oldTicks) return;
    let saved: string | null = null;
    try { saved = localStorage.getItem(OLD_TICKS_KEY); } catch { /* Nothing to bring over. */ }
    if (!saved) return;
    let ticks: unknown;
    try { ticks = JSON.parse(saved); } catch { ticks = {}; }
    callChecklist({ action: "import", ticks }).then(({ imported }) => {
      localStorage.removeItem(OLD_TICKS_KEY);
      if (imported) { toast.success("Your go-live ticks are now saved to your account"); router.refresh(); }
    }, () => { /* Kept in the browser, and tried again next time. */ });
  }, [oldTicks, router]);

  // On a phone the steps are one sideways row: keep the open one in view.
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const row = nav.current, open = row?.querySelector<HTMLElement>(".is-active");
    if (row && open && row.scrollWidth > row.clientWidth) row.scrollLeft += open.getBoundingClientRect().left - row.getBoundingClientRect().left - (row.clientWidth - open.offsetWidth) / 2;
  }, [at, list.id]);

  const remember = (store: string, place: string | null) => window.history.replaceState(null, "", `/admin/setup?${new URLSearchParams({ store, ...(place ? { step: place } : {}) })}`);
  const open = (place: string) => { setChosen(place); setError(""); remember(list.id, place); };
  const choose = (id: string) => { setStoreId(id); setChosen(null); setError(""); remember(id, null); };
  async function mode(value: "spotlight" | "catalog") {
    setPending(true); setError("");
    try {
      const response = await fetch("/api/admin/setup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "mode", mode: value }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Could not save your choice.");
      router.push("/admin/site");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Please try again."); setPending(false); }
  }

  const missingAccount = !setup.store.name.trim() || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(setup.store.support_email);
  const item = (key: string, title: string, mark: ChecklistStep, note?: string) => <Button key={key} variant="ghost" type="button" className={`setup-step ${at === key ? "is-active" : ""}`} aria-current={at === key ? "step" : undefined} onClick={() => open(key)}>
    <StepMark step={mark} /><span><strong>{title}</strong>{note && <em>{note}</em>}</span><ArrowRight size={15} />
  </Button>;
  const saleDone = sale.filter((entry) => !isOpen(entry)).length;

  return <div className="settings-page setup-page">
    <header className="setup-hero">
      <div>
        <h1>{list.clear ? `${list.name} is all clear.` : list.live ? `Next for ${list.name}` : list.kind === "new" ? "Let’s open your first store." : `Let’s open ${list.name}.`}</h1>
        <p>{list.clear ? "Nothing is open. New orders and supplier changes show up here." : "Everything this store needs, from your details to your first sale. PodStore ticks most of it off by itself."}</p>
        <div className="setup-hero-row">
          {setup.lists.length > 1 && <Select items={setup.lists.map((entry) => ({ value: entry.id, label: entry.name }))} value={list.id} onValueChange={(value) => { if (value) choose(value); }}>
            <SelectTrigger className="setup-store" aria-label="Store"><SelectValue /></SelectTrigger>
            <SelectContent alignItemWithTrigger={false} className={monaSans.variable}>{setup.lists.map((entry) => <SelectItem key={entry.id} value={entry.id}><span className="setup-store-option">{entry.name}<small>{KIND_LABELS[entry.kind]} · {entry.clear ? "All clear" : `${entry.total - entry.done} open`}</small></span></SelectItem>)}</SelectContent>
          </Select>}
          <div className="setup-hero-progress">
            <div className="setup-progress-label"><strong>{list.done} of {list.total} done</strong><span>{list.sold ? "First sale made" : "No sale yet"}</span></div>
            <Progress className="setup-progress" value={(list.done / list.total) * 100} aria-label="Checklist progress" />
          </div>
        </div>
      </div>
    </header>
    <div className="setup-layout">
      <nav ref={nav} className="setup-steps" aria-label="Checklist">
        {(["setup", "sale", "run"] as const).map((group) => {
          const steps = list.steps.filter((entry) => entry.group === group);
          if (!steps.length) return null;
          return <div key={group} className="setup-group"><h2>{GROUP_LABELS[group]}</h2>
            {group === "sale" ? item(SALE, "Bring in shoppers", { ...sale[0], blocking: false, status: saleDone === sale.length ? "done" : "open" }, `${saleDone} of ${sale.length} done`)
              : steps.map((entry) => item(entry.id, entry.title, entry, entry.status === "skipped" ? "Skipped" : entry.blocking && isOpen(entry) ? "Needs you now" : undefined))}
          </div>;
        })}
      </nav>
      <div className="setup-detail" aria-live="polite">
        {error && <p role="alert" className="form-error">{error}</p>}
        {at === SALE ? list.live && list.productId
          ? <Card className="setup-card"><LaunchPanel key={list.id} productId={list.productId} onChange={() => router.refresh()} /></Card>
          : <Card className="setup-card"><span className="setup-big-icon"><Rocket size={26} /></span><h2>These open once you publish.</h2><p>A short link, a Pin, an email, a pop-up, a bag offer and Google each need a page shoppers can open.</p><Button type="button" className="button primary" onClick={() => open(placeOf(list.next?.group === "sale" ? null : list.next))}>Go to the next step<ArrowRight size={15} /></Button></Card>
        : step?.id === "details" && missingAccount ? <SettingsForm store={setup.store} submitLabel="Save and continue" />
        : step?.id === "payments" ? <PaymentSettings {...setup.payments} />
        : step?.id === "product" && list.kind === "new" ? <FirstStore setup={setup} pending={pending} onMode={mode} />
        : step ? <StepCard list={list} step={step} /> : null}
      </div>
    </div>
    <section className="setup-extras" aria-labelledby="setup-extras-title">
      <div>{setup.domains[list.id]?.current ? <><h2 id="setup-extras-title">Also for this store</h2><p>Its web address, and help with running it.</p></>
        : <><h2 id="setup-extras-title">Whenever you’re ready</h2><p>Your store’s PodStore address works from day one. These can come now or later.</p></>}</div>
      <div className="setup-extra-grid">
        <DomainCard list={list} state={setup.domains[list.id]} />
        {setup.assistantsEnabled && <Link href="/admin/connections?tab=assistants" className="setup-extra">
          <span className="setup-extra-logos" aria-hidden="true"><Image src="/brand/assistants/claude.svg" alt="" width={24} height={24} unoptimized /><Image src="/brand/assistants/openai.svg" alt="" width={24} height={24} unoptimized /></span>
          <div><strong>An assistant by your side</strong><p>Connect an AI assistant to research products and prepare drafts, or manage everything yourself.</p></div><ArrowUpRight size={17} />
        </Link>}
      </div>
    </section>
  </div>;
}

/** This store's own domain: what it is, whether it works, and what to do when it doesn't. */
function DomainCard({ list, state }: { list: StoreChecklist; state?: DomainState }) {
  const target = list.kind === "new" || list.kind === "other" ? null : list.kind === "storefront" ? `storefront:${list.id}` : list.id;
  const href = target ? `/admin/domains?product=${encodeURIComponent(target)}` : "/admin/domains";
  const now = state?.current, change = state?.change, works = !!now && settled(now.stage);
  // A working domain is finished, even while another is being set up to replace it.
  const text = !now ? "Give your store a web address of its own." : !works ? `${now.wrong} ${now.next}`
    : !change ? "Shoppers open your store at this address." : change.stage === "ready" ? `${change.hostname} is ready to replace it. Switch when you like.` : `Changing to ${change.hostname}. ${change.wrong}`;
  return <Link href={href} className={`setup-extra setup-domain${now ? works ? " is-good" : " is-wrong" : ""}`}>
    <span className="setup-extra-icon"><Globe size={23} /></span>
    <div><span className="setup-domain-title"><strong>{now ? <>Your domain: <span>{now.hostname}</span></> : "Your own domain"}</strong>{now && <em>{works ? <Check size={12} strokeWidth={3} aria-hidden="true" /> : <TriangleAlert size={12} strokeWidth={2.4} aria-hidden="true" />}{STAGE_LABELS[now.stage]}</em>}</span><p>{text}</p></div>
    <span className="setup-domain-go">{!now ? "Add a domain" : works ? "Manage" : "Fix it"}<ArrowUpRight size={16} aria-hidden="true" /></span>
  </Link>;
}

function StepCard({ list, step }: { list: StoreChecklist; step: ChecklistStep }) {
  const Icon = step.status === "done" ? CheckCircle2 : step.id === "plan" ? CreditCard : step.id === "publish" ? Rocket : step.id === "product" ? Package : step.id === "details" ? Store : Sparkles;
  const problems = step.status === "open" ? (step.problems ?? []).filter((problem) => problem !== step.detail) : [];
  return <Card className={`setup-card is-${step.status}`}>
    <span className="setup-big-icon"><Icon size={26} /></span>
    <h2>{step.title}</h2>
    <p>{step.detail}</p>
    {problems.length > 0 && <ul className="setup-problems">{problems.map((problem) => <li key={problem}>{problem}</li>)}</ul>}
    <StepActions key={step.id} store={list.id} step={step} primary={step.status !== "done"} />
  </Card>;
}

/** Before there is a store: a storefront, or one product on a page of its own. */
function FirstStore({ setup, pending, onMode }: { setup: SetupState; pending: boolean; onMode: (mode: "spotlight" | "catalog") => void }) {
  return <Card className="setup-card">
    <h2>What are you opening?</h2>
    {setup.storefrontsEnabled && <><p>A storefront is your own branded shop. Next you&apos;ll choose a design and add products.</p><StoreModeChoice value={null} disabled={pending} onChange={onMode} /></>}
    {setup.storefrontsEnabled && <p className="setup-or">Or put one product on a page of its own, without a storefront:</p>}
    <div className="setup-types">
      <Link className="setup-type" href="/admin/products/new"><FileText size={28} /><strong>One digital product</strong><span>A guide or template, on a page of its own</span></Link>
      <Link className="setup-type" href="/admin/products/new-store"><Package size={28} /><strong>One physical product</strong><span>With options, delivery and returns, on a page of its own</span></Link>
    </div>
    <p className="setup-good"><Check size={15} />Everything stays a private draft until you publish.</p>
  </Card>;
}
