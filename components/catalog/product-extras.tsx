"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowRight, Heart, Mail, Plus, ShoppingBag } from "lucide-react";
import type { SiteProduct } from "@/lib/store-site";
import { money, useSavedItems, useShop, useStoreCart } from "./store-cart";

// Storefront-only touches for product pages and the newsletter block. Each renders nothing outside a
// storefront (no shop context), so standalone product pages stay exactly as they were.

/** The heart next to the buy button: saves the product to this browser's saved items. */
export function ProductSave({ id, name }: { id: string; name: string }) {
  const saved = useSavedItems();
  if (!saved) return null;
  const on = saved.has(id);
  return (
    <button
      type="button"
      className={`catalog-product-save ${on ? "is-on" : ""}`}
      aria-pressed={on}
      aria-label={on ? `Remove ${name} from saved` : `Save ${name}`}
      onClick={() => saved.toggle(id)}
    >
      <Heart size={18} fill={on ? "currentColor" : "none"} aria-hidden="true" />
      <span>{on ? "Saved" : "Save for later"}</span>
    </button>
  );
}

/** Short answers to what shoppers ask before buying, each linking to the shop's full page. */
export function ProductGoodToKnow({ kind }: { kind: "digital" | "physical" }) {
  const shop = useShop();
  if (!shop) return null;
  const rows: [string, React.ReactNode][] = [
    [
      kind === "digital" ? "Delivery" : "Shipping",
      kind === "digital" ? (
        <p>Your download link arrives by email right after payment. It works for 14 days and up to 5 downloads.</p>
      ) : (
        <p>Shipping costs and delivery times are shown above and confirmed at checkout. Your order confirmation arrives by email.</p>
      ),
    ],
    [
      "Returns & refunds",
      <p key="r">
        Changed your mind, or something isn&apos;t right? <Link href={`${shop.base}/refunds`}>Read our shipping &amp; returns policy</Link>.
      </p>,
    ],
    [
      "Questions",
      <p key="q">
        Ask us anything before you buy. <Link href={`${shop.base}/support`}>Contact us</Link> and we&apos;ll reply by email.
      </p>,
    ],
  ];
  return (
    <div className="catalog-know">
      {rows.map(([title, body]) => (
        <details key={title}>
          <summary>
            {title}
            <Plus size={18} aria-hidden="true" />
          </summary>
          {body}
        </details>
      ))}
    </div>
  );
}

/** The newsletter block's form. Signing up sends a confirmation email first (double opt-in). */
export function NewsletterForm({ shopName, preview = false, note, iconField = false }: {
  /** Named once they sign up, so they know whose email to look for. */
  shopName: string;
  preview?: boolean;
  /** The owner's own small print, shown ahead of how signing up works. */
  note?: string;
  /** The centred layout puts an envelope inside the email field. */
  iconField?: boolean;
}) {
  const shop = useShop();
  const [state, setState] = useState<"idle" | "pending" | "done" | "demo">("idle");
  const [error, setError] = useState("");
  const [sentTo, setSentTo] = useState("");
  // Drafts and previews never add anyone to the real list; the form still works so the owner can try it.
  const demo = preview || !shop;
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state === "pending") return;
    if (demo) {
      setState("demo");
      return;
    }
    const form = new FormData(event.currentTarget);
    setState("pending");
    setError("");
    try {
      const res = await fetch("/api/newsletter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: form.get("email"), website: form.get("website"), storeId: shop!.storeId, storefrontId: shop!.storefrontId }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || "Something went wrong. Please try again.");
      }
      setSentTo(String(form.get("email") ?? "").trim());
      setState("done");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
      setState("idle");
    }
  }
  const field = <input id="newsletter-email" name="email" type="email" autoComplete="email" placeholder="Your email" required />;
  // The owner's line may already say how to leave; don't say it twice.
  const confirmLine = `We'll email you a link to confirm.${/unsubscri/i.test(note ?? "") ? "" : " Unsubscribe any time."}`;
  if (state === "demo")
    return (
      <p className="catalog-newsletter-done" role="status">
        <Mail size={20} aria-hidden="true" />
        This is a preview, so nothing was sent. Once the store is live, visitors get an email here to confirm their sign-up.
      </p>
    );
  if (state === "done")
    return (
      <div className="catalog-newsletter-sent" role="status">
        <span><Mail size={22} aria-hidden="true" /></span>
        <div>
          <strong>Check your inbox</strong>
          <p>Look for an email from {shopName} at <b>{sentTo}</b> and press &ldquo;Yes, subscribe me&rdquo;. If you&apos;re already subscribed, there&apos;s nothing more to do.</p>
        </div>
      </div>
    );
  return (
    <form className="catalog-newsletter-form" onSubmit={submit} noValidate>
      <div>
        <label htmlFor="newsletter-email" className="catalog-sr">
          Email address
        </label>
        {iconField ? (
          <span className="catalog-newsletter-field">
            <Mail size={18} aria-hidden="true" />
            {field}
          </span>
        ) : field}
        <input name="website" type="text" tabIndex={-1} autoComplete="off" aria-hidden="true" className="catalog-trap" />
        <button type="submit" className="catalog-button" disabled={state === "pending"}>
          {state === "pending" ? "Sending…" : "Subscribe"}
          <ArrowRight size={18} aria-hidden="true" />
        </button>
      </div>
      {error ? (
        <p className="catalog-newsletter-error" role="alert">{error}</p>
      ) : (
        <small>{[note?.trim(), demo ? "Preview: sign-ups open when the store goes live." : confirmLine].filter(Boolean).join(" ")}</small>
      )}
    </form>
  );
}

/** Options, price and Add to bag for a product in a draft preview. The bag works; checkout stays off. */
export function PreviewBuyBox({ product, onVariant }: {
  product: SiteProduct;
  /** Told when the shopper picks an option, so the page can show that option's photo. */
  onVariant?: (variant: SiteProduct["variants"][number]) => void;
}) {
  const cart = useStoreCart();
  const [variantId, setVariantId] = useState((product.variants.find((v) => !v.soldOut) ?? product.variants[0])?.id);
  const variant = product.variants.find((v) => v.id === variantId);
  const price = variant?.price ?? product.price;
  return (
    <div className="catalog-preview-buy">
      <strong className="catalog-preview-price">{price == null ? "Price not set" : money(price, product.currency)}</strong>
      {product.kind === "physical" && product.variants.length > 1 && (
        <fieldset>
          <legend>Options</legend>
          <div>
            {product.variants.map((v) => (
              <button
                key={v.id}
                type="button"
                aria-pressed={v.id === variantId}
                data-unavailable={v.soldOut || undefined}
                className={v.id === variantId ? "is-on" : undefined}
                onClick={() => {
                  setVariantId(v.id);
                  onVariant?.(v);
                }}
              >
                {v.label}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <div className="catalog-preview-actions">
        <button
          type="button"
          className="catalog-button"
          disabled={!cart || price == null || !!variant?.soldOut}
          onClick={() => cart?.add(product, variantId)}
        >
          <ShoppingBag size={18} aria-hidden="true" />
          {variant?.soldOut ? "Sold out" : "Add to bag"}
        </button>
        <ProductSave id={product.id} name={product.name} />
      </div>
      <small>This is a draft preview. Try the bag as a shopper would; checkout opens once your store is live.</small>
    </div>
  );
}
