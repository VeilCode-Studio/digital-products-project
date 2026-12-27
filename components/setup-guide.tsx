"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CircleCheck,
  FileText,
  Globe,
  Package,
  RefreshCw,
  Sparkles,
  Store,
  Truck,
  CreditCard,
  Rocket,
} from "lucide-react";
import { StoreModeChoice } from "./catalog/store-mode-choice";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { SettingsForm } from "@/components/settings-form";
import { PaymentSettings } from "@/components/payment-settings";
import type { SetupState, SetupStepId } from "@/lib/setup-state";

const ICONS = {
  design: Sparkles,
  profile: Store,
  product: Package,
  shipping: Truck,
  payments: CreditCard,
  billing: CreditCard,
  launch: Rocket,
};
export function SetupGuide({
  setup,
  initialStep,
}: {
  setup: SetupState;
  initialStep?: SetupStepId;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<SetupStepId>(
    initialStep ?? setup.steps.find((s) => !s.done)?.id ?? "launch",
  );
  const [pending, setPending] = useState(false),
    [error, setError] = useState("");
  const step = setup.steps.find((s) => s.id === selected) ?? setup.steps[0];
  const changeStep = (id: SetupStepId) => {
    setSelected(id);
    setError("");
    window.history.replaceState(null, "", `/admin/setup?step=${id}`);
  };
  const next = () =>
    changeStep(
      setup.steps[
        Math.min(
          setup.steps.findIndex((s) => s.id === step.id) + 1,
          setup.steps.length - 1,
        )
      ].id,
    );
  async function save(
    body:
      | { action: "mode"; mode: "spotlight" | "catalog" }
      | { action: "kind"; kind: "digital" | "physical" }
      | { action: "complete" },
  ) {
    if (body.action === "kind" && body.kind === setup.kind) return;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/admin/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error || "Could not save setup progress.");
      if (body.action === "complete") router.push("/admin");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Please try again.");
    } finally {
      setPending(false);
    }
  }
  const problems =
    step.id === "shipping" ? setup.shippingProblems : setup.productProblems;
  return (
    <div className="settings-page setup-page">
      <header className="setup-hero">
        <div>
          <span className="eyebrow">YOUR NEXT CHAPTER</span>
          <h1>
            {setup.finished
              ? "Your store is ready."
              : "Let’s bring your store to life."}
          </h1>
          <p>
            A few focused steps, then you’re ready to share. Your progress stays
            with your workspace.
          </p>
          <div className="setup-progress-label">
            <strong>
              {setup.completed} of {setup.steps.length} steps complete
            </strong>
            <span>
              {Math.round((setup.completed / setup.steps.length) * 100)}%
            </span>
          </div>
          <Progress
            className="setup-progress"
            value={(setup.completed / setup.steps.length) * 100}
            aria-label="Store setup progress"
          />
        </div>
        <div className="setup-art" aria-hidden="true">
          <div className="setup-art-browser">
            <span />
            <span />
            <span />
            <small>Your storefront</small>
          </div>
          <div className="setup-art-shop">
            <Store size={20} />
            <strong>{setup.store.name}</strong>
            <span className="setup-art-line" />
            <div className="setup-art-product">
              {setup.product?.coverUrl ? (
                <Image
                  src={setup.product.coverUrl}
                  alt=""
                  width={96}
                  height={88}
                  unoptimized
                />
              ) : setup.kind === "physical" ? (
                <Package size={48} strokeWidth={1.1} />
              ) : (
                <FileText size={48} strokeWidth={1.1} />
              )}
              <div>
                <b>{setup.product?.name ?? "Your first good idea"}</b>
                <span>
                  {setup.kind === "physical"
                    ? "Made for your customers"
                    : "Ready to make something useful"}
                </span>
              </div>
            </div>
            <span className="setup-art-cta">
              {setup.ready ? "Ready to share" : "Taking shape"}
              <ArrowUpRight size={13} />
            </span>
          </div>
          <span className="setup-art-tag">
            <Check size={13} />
            One step closer
          </span>
        </div>
      </header>
      {setup.storefrontsEnabled !== false && !setup.store.site_mode && (
        <section className="setup-format-choice">
          <span className="eyebrow">START WITH THE RIGHT SHAPE</span>
          <h2>One hero product, or a whole collection?</h2>
          <p>
            Choose your store format first. Both support your own look, product
            pages and secure payments.
          </p>
          <StoreModeChoice
            value={null}
            disabled={pending}
            onChange={(mode) => save({ action: "mode", mode })}
          />
        </section>
      )}
      <div className="setup-layout">
        <nav className="setup-steps" aria-label="Store setup steps">
          {setup.steps.map((item, index) => {
            const Icon = ICONS[item.id];
            return (
              <Button
                key={item.id}
                variant="ghost"
                type="button"
                className={`setup-step ${step.id === item.id ? "is-active" : ""}`}
                aria-current={step.id === item.id ? "step" : undefined}
                onClick={() => changeStep(item.id)}
              >
                <span
                  className={`setup-step-number ${item.done ? "is-done" : ""}`}
                >
                  {item.done ? <Check size={15} /> : <Icon size={16} />}
                </span>
                <span>
                  <small>
                    Step {index + 1}
                    {item.done ? " · Complete" : ""}
                  </small>
                  <strong>{item.title}</strong>
                  <em>{item.detail}</em>
                </span>
                <ArrowRight size={15} />
              </Button>
            );
          })}
        </nav>
        <div className="setup-detail" aria-live="polite">
          {step.id==='billing'&&<Card className="setup-card"><span className="setup-big-icon"><CreditCard size={26}/></span><h2>Ready for your first sale?</h2><p>Your 14-day trial began when you created this workspace. Choose a plan to keep creating and selling after it ends. Launch is $19/month or $190/year. Stripe processing fees apply separately.</p><Link href="/admin/billing" className="button primary">Choose your plan <ArrowUpRight size={15}/></Link></Card>}
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          {step.id === "design" && (
            <Card className="setup-card">
              <span className="setup-big-icon">
                <Sparkles size={26} />
              </span>
              <h2>Make your store feel like you.</h2>
              <p>
                Choose a visual direction, add your products and collections,
                and make every color, page and section your own.
              </p>
              <Link href="/admin/site" className="button primary">
                Open your storefront studio
                <ArrowUpRight size={15} />
              </Link>
              <StepFooter
                done={step.done}
                onNext={next}
                onRefresh={() => router.refresh()}
              />
            </Card>
          )}
          {step.id === "profile" && (
            <SettingsForm
              store={setup.store}
              onSaved={next}
              submitLabel="Save and continue"
            />
          )}
          {step.id === "product" && (
            <Card className="setup-card">
              <span className="setup-kicker">MAKE IT YOURS</span>
              <h2>What will you sell first?</h2>
              <p>
                Start with one type. You can sell digital and physical products
                from the same workspace.
              </p>
              <div className="setup-types">
                {(["digital", "physical"] as const).map((kind) => (
                  <Button
                    key={kind}
                    type="button"
                    variant="outline"
                    className={`setup-type ${setup.kind === kind ? "is-selected" : ""}`}
                    aria-pressed={setup.kind === kind}
                    disabled={pending}
                    onClick={() => save({ action: "kind", kind })}
                  >
                    {kind === "digital" ? (
                      <FileText size={28} />
                    ) : (
                      <Package size={28} />
                    )}
                    <strong>
                      {kind === "digital"
                        ? "Digital products"
                        : "Physical products"}
                    </strong>
                    <span>
                      {kind === "digital"
                        ? "PDFs, templates and downloadable tools"
                        : "Products with variants, delivery and returns"}
                    </span>
                    {setup.kind === kind && (
                      <Check size={16} className="setup-type-check" />
                    )}
                  </Button>
                ))}
              </div>
              {setup.kind && (
                <>
                  <div className="setup-task">
                    <h3>
                      {setup.product
                        ? setup.product.name
                        : "Create your first draft"}
                    </h3>
                    {setup.product ? (
                      <p>
                        Your{" "}
                        {setup.product.status === "published"
                          ? "published product"
                          : "draft"}{" "}
                        is saved. Finish these details in the product editor.
                      </p>
                    ) : (
                      <p>
                        Add a name, price, images and{" "}
                        {setup.kind === "digital"
                          ? "the file your customer will download"
                          : "your product’s variants"}
                        . Drafts stay private.
                      </p>
                    )}
                    {setup.productProblems.length > 0 && setup.product && (
                      <ul className="setup-problems">
                        {setup.productProblems.map((problem) => (
                          <li key={problem}>{problem}</li>
                        ))}
                      </ul>
                    )}
                    <Link
                      className="button primary"
                      href={
                        setup.product?.editorHref ??
                        (setup.kind === "digital"
                          ? "/admin/products/new"
                          : "/admin/products/new-store")
                      }
                    >
                      {setup.product
                        ? "Open product editor"
                        : "Create first product"}
                      <ArrowUpRight size={15} />
                    </Link>
                  </div>
                  <StepFooter
                    done={step.done}
                    onNext={next}
                    onRefresh={() => router.refresh()}
                  />
                </>
              )}
            </Card>
          )}
          {step.id === "shipping" && (
            <Card className="setup-card">
              <span className="setup-big-icon">
                <Truck size={26} />
              </span>
              <h2>Set clear delivery expectations.</h2>
              <p>
                Use the Shipping, Brand and Policies tabs in your physical store
                editor. The same details power checkout and your store’s policy
                pages.
              </p>
              {problems.length > 0 ? (
                <ul className="setup-problems">
                  {problems.map((problem) => (
                    <li key={problem}>{problem}</li>
                  ))}
                </ul>
              ) : (
                <p className="setup-good">
                  <CircleCheck size={17} />
                  Shipping and policy details are saved.
                </p>
              )}
              {setup.product && (
                <Link
                  className="button primary"
                  href={setup.product.editorHref}
                >
                  Set shipping and policies
                  <ArrowUpRight size={15} />
                </Link>
              )}
              <StepFooter
                done={step.done}
                onNext={next}
                onRefresh={() => router.refresh()}
              />
            </Card>
          )}
          {step.id === "payments" && (
            <>
              <PaymentSettings {...setup.payments} />
              <div className="setup-payment-next">
                <StepFooter
                  done={step.done}
                  onNext={next}
                  onRefresh={() => router.refresh()}
                />
              </div>
            </>
          )}
          {step.id === "launch" && (
            <Card className="setup-card">
              <span className="setup-big-icon">
                <Rocket size={26} />
              </span>
              <h2>Give it a final look.</h2>
              <p>
                Preview your product page, then publish from its editor.
                Publishing uses the existing product and payment checks.
              </p>
              <ul className="setup-review">
                {setup.steps
                  .filter((s) => s.id !== "launch")
                  .map((s) => (
                    <li key={s.id}>
                      <span className={s.done ? "is-done" : ""}>
                        {s.done ? <Check size={14} /> : <span />}
                      </span>
                      {s.title}
                      <b>{s.done ? "Ready" : "Needs attention"}</b>
                    </li>
                  ))}
                <li>
                  <span
                    className={
                      setup.product?.status === "published" ? "is-done" : ""
                    }
                  >
                    {setup.product?.status === "published" ? (
                      <Check size={14} />
                    ) : (
                      <span />
                    )}
                  </span>
                  Product published
                  <b>
                    {setup.product?.status === "published"
                      ? "Live"
                      : "Still a draft"}
                  </b>
                </li>
              </ul>
              <div className="setup-launch-actions">
                {setup.product && (
                  <>
                    <Link
                      href={setup.product.previewHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="button secondary"
                    >
                      Preview page
                      <ArrowUpRight size={15} />
                    </Link>
                    <Link
                      href={setup.product.editorHref}
                      className="button secondary"
                    >
                      Open publish settings
                      <ArrowRight size={15} />
                    </Link>
                  </>
                )}
                <Button
                  type="button"
                  className="button primary"
                  disabled={pending || !setup.ready}
                  onClick={() => save({ action: "complete" })}
                >
                  {pending
                    ? "Saving…"
                    : setup.finished
                      ? "Return to overview"
                      : "Finish setup"}
                  <Check size={16} />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="setup-refresh"
                  onClick={() => router.refresh()}
                >
                  <RefreshCw size={14} />
                  Refresh progress
                </Button>
              </div>
              {!setup.ready && (
                <p className="setup-footnote">
                  Finish the items above to complete setup. You can leave and
                  return anytime.
                </p>
              )}
            </Card>
          )}
        </div>
      </div>
      <section className="setup-extras" aria-labelledby="setup-extras-title">
        <div>
          <span className="eyebrow">WHEN YOU’RE READY</span>
          <h2 id="setup-extras-title">A little more you.</h2>
          <p>
            Your platform address works from day one. These extras can come now
            or later.
          </p>
        </div>
        <div className="setup-extra-grid">
          <Link href="/admin/domains" className="setup-extra">
            <span className="setup-extra-icon">
              <Globe size={23} />
            </span>
            <div>
              <strong>Your own domain</strong>
              <p>
                Give your product a custom address. You can start with the
                platform address.
              </p>
            </div>
            <ArrowUpRight size={17} />
          </Link>
          {setup.assistantsEnabled !== false && (
            <Link href="/admin/connections?tab=assistants" className="setup-extra">
              <span className="setup-extra-logos" aria-hidden="true">
                <Image
                  src="/brand/assistants/claude.svg"
                  alt=""
                  width={24}
                  height={24}
                  unoptimized
                />
                <Image
                  src="/brand/assistants/openai.svg"
                  alt=""
                  width={24}
                  height={24}
                  unoptimized
                />
              </span>
              <div>
                <strong>An assistant by your side</strong>
                <p>
                  Connect an AI assistant to research products and prepare
                  drafts, or manage everything yourself.
                </p>
              </div>
              <ArrowUpRight size={17} />
            </Link>
          )}
        </div>
      </section>
    </div>
  );
}

function StepFooter({
  done,
  onNext,
  onRefresh,
}: {
  done: boolean;
  onNext: () => void;
  onRefresh: () => void;
}) {
  return (
    <div className="setup-step-footer">
      <Button
        type="button"
        variant="ghost"
        className="setup-refresh"
        onClick={onRefresh}
      >
        <RefreshCw size={14} />
        Refresh progress
      </Button>
      <Button
        type="button"
        className="button primary"
        disabled={!done}
        onClick={onNext}
      >
        Continue
        <ArrowRight size={15} />
      </Button>
    </div>
  );
}

export function SetupReminder({
  completed,
  total,
}: {
  completed: number;
  total: number;
}) {
  return (
    <aside className="setup-reminder">
      <span>
        <Sparkles size={22} />
      </span>
      <div>
        <strong>Let’s get your store ready.</strong>
        <p>
          {completed} of {total} setup steps complete. Pick up where you left
          off.
        </p>
      </div>
      <Link href="/admin/setup" className="button primary">
        Continue setup
        <ArrowRight size={15} />
      </Link>
    </aside>
  );
}
