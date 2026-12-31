"use client";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Copy, X } from "lucide-react";
import { Countdown } from "@/components/countdown";
import { ReviewBy, ReviewWords } from "@/components/placed-review";
import { themeColors, type PublicPopup } from "@/lib/popups-shared";
import "./popups.css";

// One pop-up as shoppers see it: a centred dialog, a corner slide-in, a full-screen takeover or a bar.
// The same component draws the dashboard's live preview (preview: inline in its frame, nothing sent).

export type PopupViewProps = {
  popup: Pick<PublicPopup, "content" | "imageUrl" | "code" | "product" | "review" | "buttonHref" | "endsAt">;
  preview?: boolean;
  onClose?: () => void;
  onButton?: () => void;
  /** The email offer: resolves with the code to reveal (or null when there is none). */
  onSignup?: (email: string, website: string) => Promise<string | null>;
};

const price = (amount: number, currency: string) => new Intl.NumberFormat("en", { style: "currency", currency }).format(amount / 100);

function CodeBox({ code }: { code: string }) {
  const [state, setState] = useState<"idle" | "copied" | "selected">("idle");
  const value = useRef<HTMLSpanElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setState("copied");
    } catch {
      // Some in-app browsers block the clipboard: select the code so the shopper can copy it themselves.
      const selection = window.getSelection();
      if (value.current && selection) { selection.selectAllChildren(value.current); setState("selected"); }
    }
    setTimeout(() => setState("idle"), 2500);
  }
  return (
    <div className="popup-code">
      <span ref={value} className="popup-code-value" aria-label={`Discount code ${code}`}>{code}</span>
      <button type="button" onClick={() => void copy()} className="popup-code-copy">
        {state === "copied" ? <><Check size={15} />Copied</> : state === "selected" ? <><Check size={15} />Selected</> : <><Copy size={15} />Copy</>}
      </button>
      <span className="popup-sr" aria-live="polite">{state === "copied" ? "Code copied" : state === "selected" ? "Code selected, copy it to use at checkout" : ""}</span>
    </div>
  );
}

function Decoration({ kind }: { kind: string }) {
  if (kind === "none") return null;
  if (kind === "stripes") return <span className="popup-deco popup-deco-stripes" aria-hidden="true" />;
  const count = kind === "snow" ? 26 : kind === "confetti" ? 22 : 14;
  return (
    <span className={`popup-deco popup-deco-${kind}`} aria-hidden="true">
      {Array.from({ length: count }, (_, i) => <i key={i} style={{ "--i": i, "--x": `${(i * 37) % 100}%`, "--d": `${(i * 0.53) % 6}s` } as React.CSSProperties} />)}
    </span>
  );
}

export function PopupView({ popup, preview = false, onClose, onButton, onSignup }: PopupViewProps) {
  const { content } = popup;
  const colors = themeColors(content);
  const [email, setEmail] = useState(""), [website, setWebsite] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [revealed, setRevealed] = useState<string | null>(null), [error, setError] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const modal = !preview && (content.layout === "modal" || content.layout === "fullscreen");

  // A real modal uses the browser's top layer: focus moves in, the page behind is inert and Esc closes it.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!modal || !dialog || dialog.open) return;
    dialog.showModal();
    return () => { if (dialog.open) dialog.close(); };
  }, [modal]);
  useEffect(() => {
    if (preview || modal || !onClose) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [preview, modal, onClose]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (state === "sending") return;
    if (preview || !onSignup) { setState("done"); setRevealed(popup.code ?? "SAVE10"); return; }
    setState("sending"); setError("");
    try { setRevealed(await onSignup(email, website)); setState("done"); }
    catch (err) { setError(err instanceof Error ? err.message : "Something went wrong. Please try again."); setState("idle"); }
  }

  const style = {
    "--popup-bg": colors.background, "--popup-text": colors.text, "--popup-muted": colors.muted,
    "--popup-accent": colors.accent, "--popup-on-accent": colors.onAccent, "--popup-border": colors.border,
    ...(popup.imageUrl && content.imagePlacement === "background" ? { "--popup-image": `url("${popup.imageUrl}")` } : {}),
  } as React.CSSProperties;
  const hasImage = !!popup.imageUrl && content.layout !== "bar";
  const close = (
    <button type="button" className="popup-close" aria-label="Close" onClick={onClose}><X size={18} /></button>
  );
  const button = content.buttonLabel && popup.buttonHref ? (
    preview ? <span className="popup-button">{content.buttonLabel}<ArrowRight size={16} /></span>
      : <a className="popup-button" href={popup.buttonHref} onClick={onButton}>{content.buttonLabel}<ArrowRight size={16} /></a>
  ) : null;

  if (content.layout === "bar") {
    return (
      <div className={`popup popup-bar is-${content.position} ${preview ? "is-preview" : ""}`} style={style} role="region" aria-label={content.heading || "Announcement"}>
        <Decoration kind={content.decoration} />
        <p className="popup-bar-text">
          {content.eyebrow && <b>{content.eyebrow}</b>}
          <span>{content.heading}</span>
          {popup.code && <span className="popup-bar-code">Code <strong>{popup.code}</strong></span>}
          {content.countdown && popup.endsAt && <Countdown endsAt={popup.endsAt} hideWhenEnded className="popup-countdown is-inline" />}
        </p>
        {button}
        {close}
      </div>
    );
  }

  const success = state === "done";
  const card = (
    <div
      className={`popup-card is-${content.layout} ${hasImage ? `has-image is-image-${content.imagePlacement}` : ""}`}
      style={style}
    >
      <Decoration kind={content.decoration} />
      {hasImage && content.imagePlacement !== "background" && (
        // eslint-disable-next-line @next/next/no-img-element -- merchant images from the public bucket, sized by CSS
        <img className="popup-image" src={popup.imageUrl!} alt="" loading="eager" decoding="async" />
      )}
      <div className="popup-body">
        {close}
        {success ? (
          <>
            <span className="popup-eyebrow">{content.eyebrow || "THANK YOU"}</span>
            <h2 className="popup-heading">{content.successHeading}</h2>
            {content.successBody && <p className="popup-text">{content.successBody}</p>}
            {revealed && <CodeBox code={revealed} />}
            <button type="button" className="popup-button" onClick={onClose}>Start shopping<ArrowRight size={16} /></button>
          </>
        ) : (
          <>
            {content.eyebrow && <span className="popup-eyebrow">{content.eyebrow}</span>}
            <h2 className="popup-heading">{content.heading || "Your heading"}</h2>
            {content.body && <p className="popup-text">{content.body}</p>}
            {content.countdown && popup.endsAt && <Countdown endsAt={popup.endsAt} hideWhenEnded className="popup-countdown"><span>Ends in</span></Countdown>}
            {popup.product && (
              <a className="popup-product" href={preview ? undefined : popup.product.href} onClick={onButton}>
                {/* eslint-disable-next-line @next/next/no-img-element -- storefront product photo */}
                {popup.product.image && <img src={popup.product.image} alt="" />}
                <span><strong>{popup.product.name}</strong>{popup.product.price !== null && <em>{price(popup.product.price, popup.product.currency)}</em>}</span>
                <ArrowRight size={16} />
              </a>
            )}
            {popup.review && <figure className="popup-review">
              <ReviewWords review={popup.review} />
              <figcaption><ReviewBy review={popup.review} href={preview ? undefined : popup.review.href} /></figcaption>
            </figure>}
            {content.offer === "code" && popup.code && <CodeBox code={popup.code} />}
            {content.offer === "email" ? (
              <form className="popup-form" onSubmit={submit}>
                <label className="popup-sr" htmlFor="popup-email">Email</label>
                <input id="popup-email" type="email" required autoComplete="email" placeholder={content.emailPlaceholder} value={email} onChange={(e) => setEmail(e.target.value)} />
                <input className="popup-sr" tabIndex={-1} autoComplete="off" aria-hidden="true" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} />
                <button type="submit" className="popup-button" disabled={state === "sending"}>{state === "sending" ? "Sending…" : content.buttonLabel || "Sign up"}</button>
                {error && <p className="popup-error" role="alert">{error}</p>}
              </form>
            ) : button}
            {content.dismissLabel && <button type="button" className="popup-dismiss" onClick={onClose}>{content.dismissLabel}</button>}
          </>
        )}
      </div>
    </div>
  );

  if (preview) return <div className={`popup popup-${content.layout} is-${content.position} is-preview`}>{card}</div>;
  if (modal) {
    return (
      <dialog
        ref={dialogRef}
        className={`popup popup-${content.layout}`}
        aria-label={content.heading || "Offer"}
        onCancel={(e) => { e.preventDefault(); onClose?.(); }}
        onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
      >
        {card}
      </dialog>
    );
  }
  return <div className={`popup popup-slide is-${content.position}`} role="dialog" aria-modal="false" aria-label={content.heading || "Offer"}>{card}</div>;
}
