"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Ban, Download, KeyRound, MailCheck, RotateCcw, ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { revenueText, type CustomerDetail } from "@/lib/platform-customers-shared";

async function send(body: Record<string, unknown>) {
  const response = await fetch("/api/platform/customers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "That did not work. Please try again.");
  return result as { message: string; leftovers?: string[] };
}
const message = (error: unknown) => (error instanceof Error ? error.message : "Please try again.");

function ExportButton({ id }: { id: string }) {
  return (
    <Button variant="outline" nativeButton={false} render={<a href={`/api/platform/customers/export?id=${id}`} download />}>
      <Download size={15} />Download their data
    </Button>
  );
}

export function CustomerSupport({ customer }: { customer: CustomerDetail }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [days, setDays] = useState("7");
  const [note, setNote] = useState("");
  async function run(action: string, extra: object = {}) {
    setBusy(action);
    try {
      const result = await send({ action, id: customer.id, ...extra });
      toast.success(result.message);
      if (action === "note") setNote("");
      router.refresh();
    } catch (error) {
      toast.error(message(error));
    } finally {
      setBusy("");
    }
  }
  return (
    <section className="customers-card">
      <h2>Help them</h2>
      <div className="customer-buttons">
        {customer.verified ? (
          <Button variant="outline" disabled={!!busy} onClick={() => run("reset")}><KeyRound size={15} />Send password reset</Button>
        ) : (
          <Button variant="outline" disabled={!!busy} onClick={() => run("verify")}><MailCheck size={15} />Resend verification</Button>
        )}
        <Button variant="outline" nativeButton={false} render={<a href={`mailto:${customer.email}`} />}>Email them</Button>
        <ExportButton id={customer.id} />
        <Button variant="outline" disabled={!!busy} onClick={() => run("partner", { on: !customer.partner })}>
          {customer.partner ? "Remove partner price" : "Grant partner price"}
        </Button>
      </div>
      {customer.storeId && (
        <form className="customer-inline" onSubmit={(e) => { e.preventDefault(); void run("extend", { days: Number(days) }); }}>
          <label>Extend their trial by<Input type="number" min={1} max={90} required value={days} onChange={(e) => setDays(e.target.value)} />days</label>
          <Button type="submit" variant="outline" disabled={!!busy || customer.state === "paying"}>Extend</Button>
          {customer.state === "paying" && <small>Not needed while they pay.</small>}
        </form>
      )}
      <form className="customer-note" onSubmit={(e) => { e.preventDefault(); void run("note", { note }); }}>
        <Textarea aria-label="Private note" placeholder="A private note: what they asked, what you promised" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        <Button type="submit" variant="outline" disabled={!!busy || note.trim().length < 2}>Save note</Button>
      </form>
    </section>
  );
}

function SuspendDialog({ customer, open, onClose }: { customer: CustomerDetail; open: boolean; onClose: () => void }) {
  const router = useRouter();
  const suspended = customer.state === "suspended";
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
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
  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!next && !busy) onClose(); }}>
      <AlertDialogContent positioning="viewport" className="customer-dialog">
        <AlertDialogTitle>{suspended ? "Restore this account?" : "Suspend this account?"}</AlertDialogTitle>
        <AlertDialogDescription>
          {suspended
            ? "They can sign in again, their stores come back online and subscription charges resume."
            : "They are signed out and cannot sign in, their stores and checkout go offline, assistants stop working and subscription charges pause. Nothing is deleted, and buyers can still download what they already paid for."}
        </AlertDialogDescription>
        {!suspended && (
          <label className="customer-field">Why<Textarea maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Kept in their history. They do not see it." /></label>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="customer-dialog-actions">
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button variant={suspended ? "default" : "destructive"} disabled={busy || (!suspended && reason.trim().length < 3)} onClick={apply}>
            {busy ? "Working…" : suspended ? "Restore account" : "Suspend account"}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const STEPS = ["What goes", "Acknowledge", "Confirm"] as const;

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
    ["Products", customer.products], ["Orders", customer.orders], ["Sales", revenueText(customer.revenue)],
    ["Storefronts", customer.storefronts], ["Subscribers", customer.subscribers], ["Domains", customer.domains],
  ] as const;
  const terms = [
    { key: "forever", text: "Their account, store, files and settings are removed for good. There is no undo." },
    customer.orders > 0 && { key: "orders", text: `${customer.orders} order records go too. Buyers lose their download links. I have kept what I need for refunds and tax.` },
    customer.subscription && { key: "billing", text: "Their subscription is cancelled immediately. No refund is issued from here." },
    customer.domains > 0 && { key: "domains", text: "Their domains are disconnected. Domains bought in their name stay registered with the registrar." },
  ].filter(Boolean) as { key: string; text: string }[];

  const leave = () => { router.push("/admin/customers"); router.refresh(); };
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
  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!next) close(); }}>
      <AlertDialogContent positioning="viewport" className="customer-dialog">
        <span className="customer-dialog-icon" aria-hidden="true"><ShieldAlert size={24} /></span>
        <AlertDialogTitle>{leftovers ? "Deleted, with things left to tidy" : `Delete ${customer.storeName || customer.email}`}</AlertDialogTitle>
        {leftovers ? (
          <>
            <AlertDialogDescription>The customer is gone. Finish these by hand:</AlertDialogDescription>
            <ul className="customer-leftovers">{leftovers.map((item) => <li key={item}>{item}</li>)}</ul>
            <div className="customer-dialog-actions"><Button onClick={close}>Done</Button></div>
          </>
        ) : (
          <>
            <AlertDialogDescription>{customer.email}</AlertDialogDescription>
            <ol className="customer-steps">
              {STEPS.map((label, index) => <li key={label} aria-current={index === step ? "step" : undefined} data-done={index < step || undefined}>{label}</li>)}
            </ol>
            {step === 0 && (
              <>
                <dl className="customer-impact">
                  {counts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
                </dl>
                <p className="customer-hint">If they may come back, or you only need them to stop, suspend instead. Otherwise take a copy first.</p>
                <ExportButton id={customer.id} />
              </>
            )}
            {step === 1 && (
              <>
                {terms.map((term) => (
                  <label key={term.key} className="customer-check">
                    <Checkbox checked={ticked.includes(term.key)} onCheckedChange={(on) => setTicked((list) => (on ? [...list, term.key] : list.filter((k) => k !== term.key)))} />
                    <span>{term.text}</span>
                  </label>
                ))}
                <label className="customer-field">Why are you deleting them?<Textarea maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Kept in the record of this deletion" /></label>
              </>
            )}
            {step === 2 && (
              <form id="customer-delete" onSubmit={(e) => { e.preventDefault(); if (matches && password && !busy) void remove(); }}>
                <label className="customer-field"><span>Type <strong>{customer.email}</strong></span><Input autoComplete="off" spellCheck={false} value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Customer email to confirm" /></label>
                <label className="customer-field">Your password<Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
              </form>
            )}
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="customer-dialog-actions">
              <AlertDialogCancel disabled={busy}>Keep customer</AlertDialogCancel>
              {step > 0 && <Button variant="ghost" disabled={busy} onClick={() => { setStep(step - 1); setError(""); }}>Back</Button>}
              {step === 0 && <Button variant="destructive" onClick={() => setStep(1)}>Continue</Button>}
              {step === 1 && <Button variant="destructive" disabled={ticked.length < terms.length || reason.trim().length < 3} onClick={() => setStep(2)}>Continue</Button>}
              {step === 2 && <Button type="submit" form="customer-delete" variant="destructive" disabled={busy || !matches || !password}><Trash2 size={15} />{busy ? "Deleting…" : "Delete for good"}</Button>}
            </div>
          </>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function CustomerDanger({ customer }: { customer: CustomerDetail }) {
  const [dialog, setDialog] = useState<"" | "suspend" | "delete">("");
  const suspended = customer.state === "suspended";
  return (
    <section className="customers-card customer-danger">
      <div>
        <h2>{suspended ? "This account is suspended" : "Access"}</h2>
        <p>{suspended ? customer.suspendedReason || "Sign-in is blocked and their stores are offline." : "Suspend to stop them without losing anything. Delete to remove them entirely."}</p>
      </div>
      <div className="customer-buttons">
        <Button variant="outline" onClick={() => setDialog("suspend")}>{suspended ? <><RotateCcw size={15} />Restore</> : <><Ban size={15} />Suspend</>}</Button>
        <Button variant="destructive" onClick={() => setDialog("delete")}><Trash2 size={15} />Delete customer</Button>
      </div>
      <SuspendDialog customer={customer} open={dialog === "suspend"} onClose={() => setDialog("")} />
      <DeleteDialog customer={customer} open={dialog === "delete"} onClose={() => setDialog("")} />
    </section>
  );
}
