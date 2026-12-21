"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  Check,
  CircleAlert,
  CreditCard,
  Layers,
  Package,
  RefreshCw,
  ShoppingCart,
  Sparkles,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  PLANS,
  type BillingInterval,
  type PaidPlan,
} from "@/lib/billing-plans";
import { planChoiceQuery, type PlanChoice } from "@/lib/plan-choice";
import type { billingData } from "@/lib/billing";
type Data = Awaited<ReturnType<typeof billingData>>;
const features = {
  build: [
    "Create digital and physical product drafts",
    "Design your own look",
    "Private previews",
  ],
  launch: [
    "Publish digital and physical product pages",
    "Receive sales in your Stripe account",
    "Custom looks and domain connection",
    "Orders, analytics and discounts",
    "Connect your own AI assistants",
  ],
  grow: [
    "Everything in Launch",
    "Branded storefronts",
    "Collections and navigation",
    "Multiple storefronts in one workspace",
  ],
};
export function PlanCards({
  growAvailable,
  publicPage = false,
  signedIn = false,
  enabled = true,
  busy = false,
  trialUsed = false,
  onChoose,
  chosen = null,
}: {
  growAvailable: boolean;
  publicPage?: boolean;
  signedIn?: boolean;
  enabled?: boolean;
  busy?: boolean;
  trialUsed?: boolean;
  onChoose?: (plan: PaidPlan, interval: BillingInterval) => void;
  /** Picked on the pricing page before signing up. */
  chosen?: PlanChoice | null;
}) {
  const [interval, setInterval] = useState<BillingInterval>(chosen?.interval ?? "month");
  const picked = chosen && (chosen.plan === "launch" || growAvailable) ? chosen.plan : null;
  return (
    <>
      <div
        className="billing-interval"
        role="group"
        aria-label="Billing frequency"
      >
        {(["month", "year"] as const).map((i) => (
          <Button
            key={i}
            type="button"
            variant={interval === i ? "default" : "outline"}
            aria-pressed={interval === i}
            onClick={() => setInterval(i)}
          >
            {i === "month" ? "Monthly" : "Yearly · 2 months free"}
          </Button>
        ))}
      </div>
      <div className={`billing-plans ${growAvailable ? "has-grow" : ""}`}>
        {(
          ["launch", ...(growAvailable ? ["grow"] : [])] as (
            | "build"
            | PaidPlan
          )[]
        ).map((plan) => (
          <Card
            key={plan}
            className={`billing-plan ${plan === (picked ?? "launch") ? "is-featured" : ""}`}
          >
            <span className="billing-plan-icon">
              {plan === "build" ? (
                <Layers />
              ) : plan === "launch" ? (
                <Sparkles />
              ) : (
                <Package />
              )}
            </span>
            <div className="billing-plan-heading">
              <h2>{PLANS[plan].name}</h2>
              {plan === picked ? <span>Your pick</span> : plan === "launch" && !picked && <span>Made for your first sale</span>}
            </div>
            <p>{PLANS[plan].description}</p>
            <div className="billing-price">
              <strong>${PLANS[plan][interval] / 100}</strong>
              <span>/{interval === "year" ? "year" : "month"}</span>
            </div>
            <small>
              {plan === "build"
                ? "14-day trial. Subscription required afterwards."
                : `Billed ${interval === "year" ? "yearly" : "monthly"} in USD. ${!trialUsed ? (publicPage ? "14-day trial available." : "Your remaining trial applies.") : ""}`}
            </small>
            <ul>
              {features[plan].map((f) => (
                <li key={f}>
                  <Check size={15} />
                  {f}
                </li>
              ))}
            </ul>
            {publicPage && signedIn ? (
              <Button
                render={<Link href={plan === "build" ? "/admin/billing" : `/admin/billing${planChoiceQuery({ plan, interval })}`} />}
                nativeButton={false}
                variant={plan === "launch" ? "default" : "outline"}
              >
                Choose in Billing <ArrowUpRight size={15} />
              </Button>
            ) : publicPage ? (
              <Button
                render={<Link href={plan === "build" ? "/auth/signup" : `/auth/signup${planChoiceQuery({ plan, interval })}`} />}
                nativeButton={false}
                variant={plan === "launch" ? "default" : "outline"}
              >
                {" "}
                {plan === "build" ? "Build for free" : "Get started"}{" "}
                <ArrowUpRight size={15} />
              </Button>
            ) : plan === "build" ? (
              <Button
                render={<Link href="/admin/products/new-store" />}
                nativeButton={false}
                variant="outline"
              >
                Keep building
              </Button>
            ) : (
              <Button
                disabled={!enabled || busy}
                onClick={() => onChoose?.(plan, interval)}
              >
                {busy
                  ? "Opening Stripe…"
                  : trialUsed
                    ? `Choose ${PLANS[plan].name}`
                    : `Choose ${PLANS[plan].name}`}
                <ArrowUpRight size={15} />
              </Button>
            )}
          </Card>
        ))}
      </div>
    </>
  );
}
export function BillingPanel({ data, chosen = null }: { data: Data; chosen?: PlanChoice | null }) {
  const router = useRouter(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    pendingMessage = /existing subscription checkout|unfinished checkout/i.test(error);
  async function act(action: string, extra: object = {}) {
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/admin/billing", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, ...extra }),
        }),
        d = await r.json();
      if (!r.ok) throw Error(d.error ?? "Billing could not be updated.");
      if (d.url) window.location.assign(d.url);
      else router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Please try again.");
    } finally {
      setBusy(false);
    }
  }
  const subscribed = data.status === "active" || (data.status === "trialing" && data.canManage);
  const date = (s: string | null) =>
    s
      ? new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(
          new Date(s),
        )
      : "";
  return (
    <div className="billing-page">
      <header className="billing-hero">
        <div>
          {subscribed ? (
            <>
              <span className="eyebrow">YOU’RE ALL SET</span>
              <h1>Your plan is active.</h1>
              <p>
                Your stores are online and ready to sell. Manage your subscription, payment method and invoices below.
              </p>
            </>
          ) : (
            <>
              <span className="eyebrow">ROOM TO GROW</span>
              <h1>Your next chapter starts here.</h1>
              <p>
                Your 14-day trial begins when your workspace is created. Choose a plan to continue after it ends.
              </p>
            </>
          )}
        </div>
        <span className="billing-hero-icon">
          <CreditCard size={52} />
        </span>
      </header>
      <Card className="billing-current">
        <div>
          <span className="eyebrow">YOUR WORKSPACE</span>
          <h2>
            {data.plan === "build" ? "Trial workspace" : PLANS[data.plan].name}
            <span>
              {data.status === "none"
                ? "No active subscription"
                : data.status.replaceAll("_", " ")}
            </span>
          </h2>
          <p>
            {data.riskHold
              ? "Selling is paused while a billing payment is reviewed. Contact support."
              : data.trialEnd && data.status === "trialing"
                ? `Your selling trial ends ${date(data.trialEnd)}.`
                : data.cancelAtPeriodEnd
                  ? `Your plan ends ${date(data.paidThrough)}. Drafts and existing order delivery remain available.`
                  : data.selling
                    ? "Your workspace can accept new sales."
                    : "Your work is saved. Choose a plan to continue after your trial."}
          </p>
        </div>
        <div className="billing-current-actions">
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => act("refresh")}
          >
            <RefreshCw size={15} />
            Refresh status
          </Button>
          {data.canManage && (
            <Button disabled={busy} onClick={() => act("portal")}>
              Manage subscription
              <ArrowUpRight size={15} />
            </Button>
          )}
        </div>
      </Card>
      <AlertDialog open={!!error} onOpenChange={(open) => { if (!open) setError(""); }}>
        <AlertDialogContent positioning="viewport" className="billing-dialog">
          <span className={`billing-dialog-icon ${pendingMessage ? "is-info" : "is-error"}`} aria-hidden="true">
            {pendingMessage ? <ShoppingCart size={26} /> : <CircleAlert size={26} />}
          </span>
          <AlertDialogTitle className="billing-dialog-title">
            {pendingMessage ? "You have a checkout in progress" : "Billing could not be updated"}
          </AlertDialogTitle>
          <AlertDialogDescription className="billing-dialog-text">
            {pendingMessage
              ? "Pick up where you left off in Stripe, or cancel it to choose a different plan. Nothing has been charged."
              : error}
          </AlertDialogDescription>
          <div className="billing-dialog-actions">
            {pendingMessage && data.pendingPlan && (
              <Button className="billing-dialog-primary" disabled={busy} onClick={() => act("checkout", data.pendingPlan!)}>
                {busy ? "Opening Stripe…" : "Continue checkout"}
                <ArrowUpRight size={16} />
              </Button>
            )}
            {pendingMessage && (
              <Button variant="outline" className="billing-dialog-danger" disabled={busy} onClick={() => act("cancel-checkout")}>
                <XCircle size={16} />
                Cancel checkout
              </Button>
            )}
            <AlertDialogCancel className="billing-dialog-close" variant="ghost" disabled={busy}>
              {pendingMessage ? "Close" : "OK"}
            </AlertDialogCancel>
          </div>
        </AlertDialogContent>
      </AlertDialog>
      {!data.enabled && (
        <p className="billing-note">
          Subscriptions are being prepared. You can continue working on your
          drafts.
        </p>
      )}
      {data.pendingCheckout && (
        <div className="billing-note">
          You have an unfinished subscription checkout. Continue with the same
          plan, or{" "}
          <Button
            variant="link"
            disabled={busy}
            onClick={() => act("cancel-checkout")}
          >
            cancel that checkout
          </Button>{" "}
          before choosing another.
        </div>
      )}
      {data.canSubscribe && (
        <PlanCards
          chosen={chosen}
          growAvailable={data.growAvailable}
          enabled={data.enabled}
          busy={busy}
          trialUsed={data.trialUsed}
          onChoose={(plan, interval) => act("checkout", { plan, interval })}
        />
      )}
      {data.partnerOffer && data.canSubscribe && (
        <section className="billing-partner" aria-labelledby="billing-partner-heading">
          <div className="billing-partner-intro">
            <div className="billing-plan-heading">
              <h2 id="billing-partner-heading">Partner</h2>
              <span>Reserved for your account</span>
            </div>
            <p>Everything in Grow, with every other plan left as it is.</p>
            <div className="billing-price">
              <strong>$0.50</strong>
              <span>/month</span>
            </div>
          </div>
          <ul>
            {features.grow.map((f) => (
              <li key={f}>
                <Check size={15} />
                {f}
              </li>
            ))}
          </ul>
          <Button disabled={!data.enabled || busy} onClick={() => act("checkout", { plan: "grow", interval: "month", offer: "partner" })}>
            {busy ? "Opening Stripe…" : "Choose Partner"}
            <ArrowUpRight size={15} />
          </Button>
        </section>
      )}
      {data.foundingOffer && data.canSubscribe && (
        <aside className="billing-founder">
          <Sparkles size={20} />
          <div>
            <strong>A little thank-you for starting early.</strong>
            <p>
              The first 50 founding subscriptions can receive Launch for
              $15/month for the first year, then $19/month. Monthly plans only;
              availability and the final amount are confirmed in Stripe
              Checkout. The trial is included in that first year.
            </p>
          </div>
        </aside>
      )}
      {data.usage && (
        <div className="billing-usage">
          <div>
            <strong>{data.usage.products}</strong>
            <span>Product drafts & listings</span>
          </div>
          <div>
            <strong>
              {Math.round(data.usage.storedBytes / 1024 / 1024)} MB
            </strong>
            <span>Managed product storage</span>
          </div>
          <div>
            <strong>{data.usage.researchIdeas}</strong>
            <span>Saved research ideas</span>
          </div>
        </div>
      )}
      <p className="billing-fine-print">
        0% platform transaction fee. Stripe processing fees apply separately.
        Domain registration and renewal are separate purchases. Your AI
        assistant subscription is separate. No automatic usage overage charges. No free plan.
        Applicable taxes are shown at checkout. Subscriptions renew
        automatically until cancelled.{" "}
        <Link href="/subscription-terms">Subscription terms</Link>.
      </p>
    </div>
  );
}
