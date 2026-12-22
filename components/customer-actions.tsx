"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft, ArrowRight, Ban, Calendar, CalendarPlus, Check, Coins, Download, Globe, Info, KeyRound, Mail, MailCheck,
  Package, RotateCcw, ShieldAlert, ShieldCheck, ShoppingCart, Store, Trash2, TriangleAlert, Users, X,
} from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { revenueText, shortDate, type CustomerDetail } from "@/lib/platform-customers-shared";

async function send(body: Record<string, unknown>) {
  const response = await fetch("/api/platform/customers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "That did not work. Please try again.");
  return result as { message: string; leftovers?: string[] };
}
const message = (error: unknown) => (error instanceof Error ? error.message : "Please try again.");
const exportHref = (id: string) => `/api/platform/customers/export?id=${id}`;

/** One action at a time, reported in a toast, with the page reloaded from the server afterwards. */
function useAction(id: string) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function run(action: string, extra: object = {}) {
    setBusy(true);
    try {
      const result = await send({ action, id, ...extra });
      toast.success(result.message);
      router.refresh();
      return true;
    } catch (error) {
      toast.error(message(error));
      return false;
    } finally {
      setBusy(false);
    }
  }
  return { busy, run };
}

/** Every pop-up shares this frame: icon, title and email, a close button, then the body and its buttons. */
function Frame({ open, onClose, title, subtitle, icon, tone = "danger", children }: {
  open: boolean; onClose: () => void; title: string; subtitle: string; icon: React.ReactNode; tone?: "danger" | "info"; children: React.ReactNode;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <AlertDialogContent positioning="viewport" className="customer-dialog">
        <header className="cx-head">
          <span className={`cx-icon is-${tone}`} aria-hidden="true">{icon}</span>
          <div>
            <AlertDialogTitle>{title}</AlertDialogTitle>
            <AlertDialogDescription>{subtitle}</AlertDialogDescription>
          </div>
          <AlertDialogCancel className="cx-close" aria-label="Close"><X size={22} /></AlertDialogCancel>
        </header>
        {children}
      </AlertDialogContent>
    </AlertDialog>
  );
}

function ExtendDialog({ customer, open, onClose }: { customer: CustomerDetail; open: boolean; onClose: () => void }) {
  const { busy, run } = useAction(customer.id);
  const [days, setDays] = useState("7");
  return (
    <Frame open={open} onClose={() => { if (!busy) onClose(); }} title="Extend their trial" subtitle={customer.email} icon={<CalendarPlus size={28} />} tone="info">
      <form onSubmit={async (e) => { e.preventDefault(); if (await run("extend", { days: Number(days) })) onClose(); }}>
        <div className="cx-body">
          <label className="cx-field">Days to add<Input type="number" min={1} max={90} required value={days} onChange={(e) => setDays(e.target.value)} /></label>
          <p className="cx-lead">Days are added to the trial&apos;s end, or counted from today if it has already ended.</p>
        </div>
        <footer className="cx-foot">
          <AlertDialogCancel className="cx-btn" disabled={busy}>Cancel</AlertDialogCancel>
          <button type="submit" className="cx-btn is-primary" disabled={busy}>{busy ? "Working…" : "Extend trial"}</button>
        </footer>
      </form>
    </Frame>
  );
}

/** The one thing about this account that needs attention, if any, with the action that deals with it. */
export function CustomerNotice({ customer: c }: { customer: CustomerDetail }) {
  const { busy, run } = useAction(c.id);
  const [dialog, setDialog] = useState<"" | "extend" | "restore">("");
  const trialOnly = !c.subscription && !c.plan;
  const notice =
    c.state === "suspended" ? { text: `Suspended${c.suspendedReason ? `: ${c.suspendedReason}` : ""}`, label: "Restore account", act: () => setDialog("restore") }
    : c.state === "expired" ? (trialOnly && c.trialEnd
      ? { text: `Trial expired on ${shortDate(c.trialEnd)}`, label: "Extend trial", act: () => setDialog("extend") }
      : { text: "Their subscription has ended", label: "", act: null })
    : c.state === "past-due" ? { text: "Their payment is overdue", label: "", act: null }
    : c.state === "unverified" ? { text: "They have not verified their email", label: "Resend verification", act: () => void run("verify") }
    : c.state === "no-store" ? { text: "They signed up but have no store yet", label: "", act: null }
    : null;
  if (!notice) return null;
  return (
    <div className="cd-notice">
      <TriangleAlert size={24} aria-hidden="true" />
      <strong>{notice.text}</strong>
      {notice.act && <button type="button" className="cd-btn is-outline" disabled={busy} onClick={notice.act}>{notice.label}</button>}
      <ExtendDialog customer={c} open={dialog === "extend"} onClose={() => setDialog("")} />
      <SuspendDialog customer={c} open={dialog === "restore"} onClose={() => setDialog("")} />
    </div>
  );
}

export function CustomerSupport({ customer }: { customer: CustomerDetail }) {
  const { busy, run } = useAction(customer.id);
  const [days, setDays] = useState("7");
  const paying = customer.state === "paying";
  return (
    <section className="cd-card cd-support">
      <h2>Support actions</h2>
      <a className="cd-action" href={`mailto:${customer.email}`}><Mail size={18} aria-hidden="true" />Email customer</a>
      {customer.verified
        ? <button type="button" className="cd-action" disabled={busy} onClick={() => run("reset")}><KeyRound size={18} aria-hidden="true" />Send password reset</button>
        : <button type="button" className="cd-action" disabled={busy} onClick={() => run("verify")}><MailCheck size={18} aria-hidden="true" />Resend verification</button>}
      <a className="cd-action" href={exportHref(customer.id)} download><Download size={18} aria-hidden="true" />Download customer data</a>
      <button type="button" className="cd-action" disabled={busy} onClick={() => run("partner", { on: !customer.partner })}>
        <Users size={18} aria-hidden="true" />{customer.partner ? "Remove partner price" : "Grant partner price"}
      </button>
      {customer.storeId && (
        <form className="cd-action cd-extend" onSubmit={(e) => { e.preventDefault(); void run("extend", { days: Number(days) }); }}>
          <button type="submit" disabled={busy || paying} title={paying ? "Not needed while they pay." : undefined}><Calendar size={18} aria-hidden="true" />Extend trial</button>
          <div className="cd-trial-duration">
            <Input type="number" min={1} max={90} required aria-label="Days to add to the trial" disabled={paying} value={days} onChange={(e) => setDays(e.target.value)} />
            <span>days</span>
          </div>
        </form>
      )}
    </section>
  );
}

export function CustomerNoteForm({ id }: { id: string }) {
  const { busy, run } = useAction(id);
  const [note, setNote] = useState("");
  return (
    <form className="cd-note" onSubmit={async (e) => { e.preventDefault(); if (await run("note", { note })) setNote(""); }}>
      <Textarea aria-label="Private note" placeholder="A private note: what they asked, what you promised" required minLength={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      <button type="submit" className="cd-btn is-primary" disabled={busy}>Save note</button>
    </form>
  );
}

function SuspendDialog({ customer, open, onClose }: { customer: CustomerDetail; open: boolean; onClose: () => void }) {
  const router = useRouter();
  const suspended = customer.state === "suspended";
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function close() {
    if (busy) return;
    setReason(""); setError("");
    onClose();
  }
  async function apply() {
    setBusy(true);
    setError("");
    try {
      await send({ action: suspended ? "restore" : "suspend", id: customer.id, reason });
      setReason("");
      onClose();
      router.refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  const name = customer.storeName || customer.email;
  return (
    <Frame open={open} onClose={close} title={`${suspended ? "Restore" : "Suspend"} ${name}`} subtitle={customer.email} icon={suspended ? <RotateCcw size={28} /> : <Ban size={28} />} tone={suspended ? "info" : "danger"}>
      <div className="cx-body">
        <p className="cx-lead">
          {suspended
            ? "They can sign in again, their stores come back online and subscription charges resume."
            : "They are signed out and cannot sign in, their stores and checkout go offline and subscription charges pause. Nothing is deleted, and buyers can still download what they paid for."}
        </p>
        {!suspended && (
          <label className="cx-field">Reason for suspension<Textarea maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Kept in their history. They do not see it." /></label>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
      </div>
      <footer className="cx-foot">
        <AlertDialogCancel className="cx-btn" disabled={busy}>Cancel</AlertDialogCancel>
        <button type="button" className={`cx-btn ${suspended ? "is-primary" : "is-danger"}`} disabled={busy || (!suspended && reason.trim().length < 3)} onClick={apply}>
          {busy ? "Working…" : suspended ? "Restore account" : "Suspend account"}
        </button>
      </footer>
    </Frame>
  );
}

const STEPS = ["Review impact", "Acknowledge", "Confirm"] as const;

/** Three steps: see what will be lost, accept each consequence, then name the account and prove it is you. */
function DeleteDialog({ customer, open, onClose }: { customer: CustomerDetail; open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [ticked, setTicked] = useState<string[]>([]);
  const [reason, setReason] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [leftovers, setLeftovers] = useState<string[] | null>(null);

  const counts = [
    { label: "Products", value: customer.products, Icon: Package },
    { label: "Orders", value: customer.orders, Icon: ShoppingCart },
    { label: "Sales", value: revenueText(customer.revenue), Icon: Coins },
    { label: "Storefronts", value: customer.storefronts, Icon: Store },
    { label: "Subscribers", value: customer.subscribers, Icon: Users },
    { label: "Domains", value: customer.domains, Icon: Globe },
  ];
  const terms = [
    { key: "forever", text: "Their account, store, files and settings are permanently removed. There is no undo." },
    customer.orders > 0 && { key: "orders", text: `${customer.orders} order records go too. Buyers lose their download links. I have kept what I need for refunds and tax.` },
    customer.subscription && { key: "billing", text: "Their subscription is cancelled immediately. No refund is issued from here." },
    customer.domains > 0 && { key: "domains", text: "Their domains are disconnected. Domains bought in their name stay registered." },
  ].filter(Boolean) as { key: string; text: string }[];

  const leave = () => { router.push("/admin/customers"); router.refresh(); };
  const back = () => { setStep(step - 1); setError(""); };
  function close() {
    if (busy) return;
    if (leftovers) return leave();
    setStep(0); setTicked([]); setReason(""); setEmail(""); setPassword(""); setError("");
    onClose();
  }
  async function remove() {
    setBusy(true);
    setError("");
    try {
      const result = await send({ action: "delete", id: customer.id, reason, email, password });
      if (result.leftovers?.length) setLeftovers(result.leftovers);
      else leave();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
      setPassword("");
    }
  }

  const matches = email.trim().toLowerCase() === customer.email.toLowerCase();
  const title = leftovers ? "Deleted, with things left to tidy" : `Delete ${customer.storeName || customer.email}`;
  return (
    <Frame open={open} onClose={close} title={title} subtitle={customer.email} icon={<ShieldAlert size={30} />}>
      {leftovers ? (
        <>
          <div className="cx-body">
            <p className="cx-lead">The customer is gone. Finish these by hand:</p>
            <ul className="cx-leftovers">{leftovers.map((item) => <li key={item}>{item}</li>)}</ul>
          </div>
          <footer className="cx-foot"><button type="button" className="cx-btn is-primary" onClick={close}>Done</button></footer>
        </>
      ) : (
        <>
          <ol className="cx-steps">
            {STEPS.map((label, index) => (
              <li key={label} aria-current={index === step ? "step" : undefined} data-done={index < step || undefined} data-line={index < Math.max(step, 1) || undefined}>
                <i aria-hidden="true">{index < step ? <Check size={16} strokeWidth={3} /> : index + 1}</i>
                <span>{label}</span>
              </li>
            ))}
          </ol>
          {step === 0 && (
            <div className="cx-body cx-step">
              <p className="cx-lead">This is a permanent action.</p>
              <dl className="cx-impact">
                {counts.map(({ label, value, Icon }) => <div key={label}><Icon size={21} strokeWidth={1.7} aria-hidden="true" /><dt>{label}</dt><dd>{value}</dd></div>)}
              </dl>
              <p className="cx-info"><Info size={20} aria-hidden="true" />If the customer may return, suspend their account instead.</p>
              <a className="cx-download" href={exportHref(customer.id)} download><Download size={19} aria-hidden="true" />Download customer data</a>
            </div>
          )}
          {step === 1 && (
            <div className="cx-body cx-step">
              <h3>Acknowledge the consequences</h3>
              {terms.map((term) => (
                <label key={term.key} className="cx-check">
                  <Checkbox checked={ticked.includes(term.key)} onCheckedChange={(on) => setTicked((list) => (on ? [...list, term.key] : list.filter((k) => k !== term.key)))} />
                  <span>{term.text}</span>
                </label>
              ))}
              <label className="cx-field">Reason for deletion<Textarea maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Kept in the record of this deletion" /></label>
              {error && <p className="form-error" role="alert">{error}</p>}
            </div>
          )}
          {step === 2 && (
            <form id="customer-delete" className="cx-body cx-step" onSubmit={(e) => { e.preventDefault(); if (matches && password && !busy) void remove(); }}>
              <h3>Confirm it is you</h3>
              <label className="cx-field"><span>Type <strong>{customer.email}</strong></span><Input autoComplete="off" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Customer email to confirm" /></label>
              <label className="cx-field">Your password<Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
              {error && <p className="form-error" role="alert">{error}</p>}
            </form>
          )}
          <footer className={`cx-foot ${step > 0 ? "is-three" : ""}`}>
            <AlertDialogCancel className="cx-btn" disabled={busy}>Keep customer</AlertDialogCancel>
            {step > 0 && <button type="button" className="cx-btn" disabled={busy} onClick={back}><ArrowLeft size={19} aria-hidden="true" />Back</button>}
            {step === 0 && <button key="one" type="button" className="cx-btn is-danger" onClick={() => setStep(1)}>Continue<ArrowRight size={19} aria-hidden="true" /></button>}
            {step === 1 && <button key="two" type="button" className="cx-btn is-danger" disabled={ticked.length < terms.length || reason.trim().length < 3} onClick={() => setStep(2)}>Continue<ArrowRight size={19} aria-hidden="true" /></button>}
            {step === 2 && <button key="three" type="submit" form="customer-delete" className="cx-btn is-danger" disabled={busy || !matches || !password}><Trash2 size={17} aria-hidden="true" />{busy ? "Deleting…" : "Delete for good"}</button>}
          </footer>
        </>
      )}
    </Frame>
  );
}

export function CustomerDanger({ customer }: { customer: CustomerDetail }) {
  const [dialog, setDialog] = useState<"" | "suspend" | "delete">("");
  const suspended = customer.state === "suspended";
  return (
    <section className="cd-card cd-access" aria-labelledby="customer-access-title">
      <div className="cd-access-copy">
        <span className="cd-access-icon" aria-hidden="true">
          {suspended ? <ShieldAlert size={24} /> : <ShieldCheck size={24} />}
        </span>
        <div>
          <h2 id="customer-access-title">Access management</h2>
          <p>{suspended
            ? "Restore access to reopen the workspace, subject to its plan."
            : "Suspend the workspace while keeping its data. Deletion permanently removes the account and workspace data."}</p>
        </div>
      </div>
      <div className="cd-access-actions">
        <Button type="button" variant="outline" className="cd-access-toggle" onClick={() => setDialog("suspend")}>
          {suspended ? <><RotateCcw size={18} aria-hidden="true" />Restore access</> : <><Ban size={18} aria-hidden="true" />Suspend access</>}
        </Button>
        <Button type="button" variant="outline" className="cd-access-delete" onClick={() => setDialog("delete")}>
          <Trash2 size={18} aria-hidden="true" />Delete customer
        </Button>
      </div>
      <SuspendDialog customer={customer} open={dialog === "suspend"} onClose={() => setDialog("")} />
      <DeleteDialog customer={customer} open={dialog === "delete"} onClose={() => setDialog("")} />
    </section>
  );
}
