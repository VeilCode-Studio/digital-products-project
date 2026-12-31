"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AppWindow, ArrowRight, Check, Copy, EyeOff, Link2, LoaderCircle, Mail, Pin, Plus, Rocket, ShoppingBag, Store } from "lucide-react";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { callApps } from "@/components/apps-view";
import { deliveryAsk, deliveryTextFailed, useDeliveryText } from "@/components/delivery-text";
import type { DeliveryAsk, DeliveryCorrection } from "@/lib/delivery-text";
import { profitAsk, useProfitConfirm } from "@/components/profit-check";
import { APPS } from "@/lib/apps";
import { LAUNCH_TITLES } from "@/lib/checklist-shared";
import { callChecklist } from "@/components/checklist/call-checklist";
import type { LaunchKey, LaunchStatus, LaunchStep } from "@/lib/launch";
import type { ShopState } from "@/lib/shop-state";
import "./launch-panel.css";

// "Get your first sale": six ways to bring shoppers to one product, each opening its own tool with the product
// already chosen. It also says, truthfully, whether shoppers can open the product at all.

const ICONS: Record<LaunchKey, typeof Link2> = { link: Link2, pin: Pin, email: Mail, popup: AppWindow, bag: ShoppingBag, google: Store };
const STATUS = { done: "Done", todo: "Not done", fix: "Needs something", none: "" } as const;

const HIDDEN: Record<Exclude<ShopState, "live" | "draft">, (name: string) => { title: string; text: string }> = {
  storefront_off: (name) => ({ title: `Shoppers can't see this yet: ${name} isn't published`, text: "This product is ready, but its page opens only once the storefront does." }),
  storefront_update: (name) => ({ title: `Shoppers can't see this yet: ${name} needs publishing again`, text: "This product joined after the storefront was last published." }),
  not_listed: (name) => ({ title: `Shoppers can't see this: ${name} doesn't list it`, text: "Tick it under Products in the storefront, then publish." }),
  not_hero: (name) => ({ title: `Shoppers can't see this: ${name} sells a different product`, text: "Choose it as the hero product, or switch the storefront to a catalog, then publish." }),
};

async function read(productId: string): Promise<LaunchStatus> {
  const response = await fetch(`/api/admin/launch?product=${encodeURIComponent(productId)}`).catch(() => null);
  const data = await response?.json().catch(() => ({}));
  if (!response?.ok) throw new Error(data?.error || "This couldn't load. Check your connection and try again.");
  return data;
}

/** `refresh` changes whenever the product was saved, so the panel reads again. */
export function LaunchPanel({ productId, refresh = 0, products, onState, onChange }: {
  productId: string; refresh?: number;
  /** On a storefront: the products to choose between. */
  products?: { id: string; name: string }[];
  onState?: (state: ShopState) => void;
  /** Something here changed the store's checklist. */
  onChange?: () => void;
}) {
  const router = useRouter();
  const [chosen, setChosen] = useState(productId);
  const id = products?.some((entry) => entry.id === chosen) ? chosen : productId;
  const [data, setData] = useState<LaunchStatus | null>(null), [error, setError] = useState("");
  const [busy, setBusy] = useState(""), [confirm, setConfirm] = useState(false);

  const load = useCallback(async () => {
    try { const next = await read(id); setData(next); setError(""); onState?.(next.state); }
    catch (failure) { setError((failure as Error).message); }
  }, [id, onState]);
  useEffect(() => {
    let current = true;
    read(id).then((next) => { if (current) { setData(next); setError(""); onState?.(next.state); } }, (failure: Error) => { if (current) setError(failure.message); });
    return () => { current = false; };
  }, [id, refresh, onState]);

  async function install(step: LaunchStep) {
    if (!step.install) return;
    setBusy(step.key);
    try { await callApps("install", step.install); toast.success(`${APPS[step.install].name} installed`); await load(); onChange?.(); }
    catch (failure) { toast.error((failure as Error).message); }
    finally { setBusy(""); }
  }
  /** "Not for me", kept on the account for this store. */
  async function skip(step: LaunchStep) {
    setBusy(step.key);
    try { await callChecklist({ action: "tick", store: data?.scope, item: step.key, on: !step.skipped }); await load(); onChange?.(); }
    catch (failure) { toast.error((failure as Error).message); }
    finally { setBusy(""); }
  }
  const profitConfirm = useProfitConfirm("free-shipping");
  const deliveryText = useDeliveryText();
  async function publish(acknowledged = false, corrections?: DeliveryCorrection[]): Promise<void> {
    if (!data?.storefront) return;
    setBusy("publish");
    try {
      const response = await fetch("/api/admin/launch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "publish-storefront", storefrontId: data.storefront.id, ...(acknowledged ? { acknowledged } : {}), ...(corrections ? { deliveryText: { corrections } } : {}) }) })
        .catch(() => { throw new Error("You seem to be offline. Check your connection and try again."); });
      const result = await response.json().catch(() => ({})) as { error?: string; error_code?: string; delivery?: DeliveryAsk[]; deliveryTextFailed?: number; held?: { name: string }[] };
      const texts = deliveryAsk(response.status, result);
      if (texts) { setConfirm(false); const agreed = await deliveryText.ask(texts, true); if (agreed) await publish(acknowledged, agreed); return; }
      const ask = profitAsk(response.status, result);
      if (ask) { setConfirm(false); const answer = await profitConfirm.ask(ask, "Publish this free-shipping amount?", "Publish anyway"); if (answer) await publish(answer === "go", corrections); return; }
      if (!response.ok) {
        // What's missing, with the way to fix it.
        const fix = response.status === 402 ? { label: "See plans", href: "/admin/billing" } : /stripe/i.test(result.error ?? "") ? { label: "Open payments", href: "/admin/settings" } : null;
        toast.error(result.error || "It couldn't be published. Please try again.", { duration: 15000, ...(fix && { action: { label: fix.label, onClick: () => router.push(fix.href) } }) });
        return;
      }
      const held = result.held?.length ?? 0;
      if (result.deliveryTextFailed) toast.warning(deliveryTextFailed(result.deliveryTextFailed), { duration: 12_000 });
      toast.success(`${data.storefront.name} is published`, { description: held ? `${held} product${held === 1 ? " isn't" : "s aren't"} ready to sell yet and stay${held === 1 ? "s" : ""} hidden.` : undefined });
      await load(); onChange?.(); router.refresh();
    } catch (failure) { toast.error((failure as Error).message, { duration: 10000 }); }
    finally { setBusy(""); setConfirm(false); }
  }
  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); toast.success("Link copied"); }
    catch { toast.error("Couldn't copy. Select the link and copy it instead."); }
  }

  const shown = data?.product.id === id ? data : null;
  const hidden = shown && shown.state !== "live" && shown.state !== "draft" ? HIDDEN[shown.state](shown.storefront?.name ?? "Its storefront") : null;
  const canPublish = shown?.state === "storefront_off" || shown?.state === "storefront_update";
  const steps = shown?.steps ?? [], done = steps.filter((step) => step.status === "done" || step.skipped).length;
  return <section className="fsale" aria-labelledby={`launch-${productId}`}>
    {profitConfirm.dialog}{deliveryText.dialog}
    <header>
      <div><h3 id={`launch-${productId}`}>Get your first sale</h3><p>{shown ? done ? `${done} of ${steps.filter((step) => step.status !== "none").length} done. Each one opens with ${shown.product.name} chosen.` : `Pick one to start. Each opens with ${shown.product.name} chosen.` : "Ways to bring shoppers to this product."}</p></div>
      {products && products.length > 1 && <Select items={products.map((entry) => ({ value: entry.id, label: entry.name }))} value={id} onValueChange={(value) => { if (value) setChosen(value); }}>
        <SelectTrigger className="fsale-pick" aria-label="Product to promote"><SelectValue /></SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>{products.map((entry) => <SelectItem key={entry.id} value={entry.id}>{entry.name}</SelectItem>)}</SelectContent>
      </Select>}
    </header>
    {error && <p className="form-error" role="alert">{error} <button type="button" className="fsale-link" onClick={() => void load()}>Try again</button></p>}
    {hidden && shown && <div className="fsale-hidden" role="status"><EyeOff size={17} aria-hidden />
      <div><strong>{hidden.title}</strong><span>{hidden.text}</span></div>
      {canPublish ? <button type="button" className="button primary small" disabled={!!busy} onClick={() => setConfirm(true)}><Rocket size={14} aria-hidden />{shown.state === "storefront_off" ? "Publish storefront" : "Publish again"}</button>
        : <Link className="button secondary small" href={`/admin/site/${shown.storefront?.id}?step=products`}>Open the storefront</Link>}
    </div>}
    {shown ? <ul className="fsale-steps">{steps.map((step) => { const Icon = ICONS[step.key], title = LAUNCH_TITLES[step.key], label = step.skipped ? "Skipped" : STATUS[step.status]; return <li key={step.key} className={`is-${step.skipped ? "none" : step.status}`}>
      <span className="fsale-icon" aria-hidden>{step.status === "done" ? <Check size={16} /> : <Icon size={16} />}</span>
      <div className="fsale-copy"><strong>{title}{label && <em>{label}</em>}</strong><p>{step.text}</p>
        {step.copy && <button type="button" className="fsale-address" onClick={() => copy(step.copy!)}><span>{step.copy.replace(/^https?:\/\//, "")}</span><Copy size={13} aria-hidden /><span className="sr-only">Copy link</span></button>}
      </div>
      <div className="fsale-actions">{step.skipped ? null : step.install ? <button type="button" className="fsale-link" disabled={!!busy} onClick={() => install(step)}>{busy === step.key ? <LoaderCircle className="fsale-spin" size={14} aria-hidden /> : <Plus size={14} aria-hidden />}{busy === step.key ? "Installing…" : `Install ${APPS[step.install].name}`}</button>
        : step.action && <Link className="fsale-link" href={step.action.href}>{step.action.label}<ArrowRight size={14} aria-hidden /></Link>}
        {(step.status === "todo" || step.status === "fix") && <button type="button" className="fsale-skip" disabled={!!busy} aria-label={`${step.skipped ? "Bring back" : "Skip"} ${title}`} onClick={() => skip(step)}>{step.skipped ? "Bring back" : "Skip"}</button>}
      </div>
    </li>; })}</ul>
      : !error && <ul className="fsale-steps" role="status" aria-label="Checking your promotion tools">{Array.from({ length: 6 }, (_, i) => <li key={i} className="is-loading" />)}</ul>}
    <AlertDialog open={confirm} onOpenChange={(open) => { if (!open && !busy) setConfirm(false); }}>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>Publish {shown?.storefront?.name}?</AlertDialogTitle>
          <AlertDialogDescription>Everything saved in its draft goes live, including design changes and any other products that are ready to sell.</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel disabled={!!busy}>Not now</AlertDialogCancel>
          <button type="button" className="button primary" disabled={!!busy} onClick={() => void publish()}>{busy === "publish" ? "Checking and publishing…" : "Publish storefront"}</button></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </section>;
}
