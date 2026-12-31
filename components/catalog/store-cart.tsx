"use client";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Image from "next/image";
import { ShoppingBag, Minus, Plus, X, ArrowRight, Heart, Lock } from "lucide-react";
import type { SiteProduct, StoreSite } from "@/lib/store-site";
import { discountedUnit, offerFor } from "@/lib/store-page";
import type { CartSelection } from "@/lib/cart-types";
import { leftForFreeShipping, type FreeShipping } from "@/lib/free-shipping";
import { pinterestCartData, trackPinterest } from "@/components/storefront/pinterest";
import { trackAds } from "@/components/storefront/tiktok";
import { continueVisit, trackVisit } from "@/components/storefront/visit-client";
import { ShipToSelect, useDelivery } from "@/components/storefront/delivery";
import { businessDays } from "@/lib/delivery-days";
import { canOffer } from "@/lib/option-picks";
import { BagOffer } from "./bag-offer";
import { BagCodeField, useBagCode } from "./bag-code";
import { US_ONLY, type DeliveryOptions } from "@/lib/shipping-countries";

// The shopper's bag and saved items for one storefront. Both live in this browser only (no account
// needed), so the storefront's own styles drive everything here: no dashboard UI kit is involved.

type Cart = {
  items: CartSelection[];
  add: (product: SiteProduct, variantId?: string) => void;
  open: () => void;
  clear: () => void;
  addById: (id: string, variantId?: string, quantity?: number) => void;
  /** A draft preview: the bag works, including draft products, but checkout stays off. */
  demo: boolean;
  /** The storefront's free-shipping goal (lib/free-shipping.ts), with the Free-shipping goal app. */
  freeShipping: FreeShipping | null;
  /** The countries the store delivers to (lib/shipping-countries.ts). */
  delivery: DeliveryOptions;
  /** Puts a code in the bag, for codes PodStore checks (lib/bag-codes.ts). */
  applyCode: (code: string) => void;
};
type Saved = {
  ids: string[];
  has: (id: string) => boolean;
  toggle: (id: string) => void;
  open: () => void;
};
const Context = createContext<Cart | null>(null);
const SavedContext = createContext<Saved | null>(null);
/** Which shop a page belongs to and its link prefix; null outside a storefront. */
const ShopContext = createContext<{ storeId: string; base: string; storefrontId?: string } | null>(null);
export const useShop = () => useContext(ShopContext);
const ProductsContext = createContext<SiteProduct[]>([]);
/** The products this storefront sells, in its own order. */
export const useShopProducts = () => useContext(ProductsContext);
export const useStoreCart = () => useContext(Context);
export const useSavedItems = () => useContext(SavedContext);
export const money = (amount: number, currency: string) =>
  new Intl.NumberFormat("en", { style: "currency", currency }).format(
    amount / 100,
  );

/** The cheapest and dearest option of a product, or null while it has no price. */
export const priceRange = (product: SiteProduct) => {
  const prices = product.variants.length
    ? product.variants.map((v) => v.price)
    : product.price != null
      ? [product.price]
      : [];
  return prices.length ? { low: Math.min(...prices), high: Math.max(...prices) } : null;
};
/** A product's price as shoppers read it: "$24.00", or "From $24.00" when options differ. */
export function productPrice(product: SiteProduct) {
  const range = priceRange(product);
  if (!range) return "Coming soon";
  return `${range.low !== range.high ? "From " : ""}${money(range.low, product.currency)}`;
}

function readList<T>(key: string, valid: (value: unknown) => value is T, max: number) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(saved) ? saved.filter(valid).slice(0, max) : [];
  } catch {
    return [];
  }
}
const validLine = (x: unknown): x is CartSelection => {
  const line = x as CartSelection | null;
  return (
    !!line &&
    typeof line.productId === "string" &&
    (line.variantId === null || typeof line.variantId === "string") &&
    Number.isInteger(line.quantity) &&
    line.quantity >= 1 &&
    line.quantity <= 10
  );
};
const validId = (x: unknown): x is string =>
  typeof x === "string" && x.length <= 64;

/** A panel that slides in from the side, built on the native modal dialog (focus, Esc and backdrop). */
export function Drawer({
  open,
  onClose,
  title,
  children,
  footer,
  side = "right",
  className = "",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  side?: "right" | "left";
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={`catalog-drawer ${className}`.trim()}
      data-live=""
      data-side={side}
      aria-label={title}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
    >
      <div className="catalog-drawer-panel">
        <header>
          <h2>{title}</h2>
          <button type="button" className="catalog-icon-button" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </header>
        <div className="catalog-drawer-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </dialog>
  );
}

export function StoreCartProvider({
  storeId,
  storefrontId,
  base = "",
  products,
  demo = false,
  offer = null,
  freeShipping = null,
  delivery = US_ONLY,
  codes = false,
  children,
}: {
  storeId: string;
  storefrontId?: string;
  base?: string;
  products: SiteProduct[];
  /** Draft previews (studio, private preview links): a working bag that never opens checkout. */
  demo?: boolean;
  /** The storefront's order bump (StoreSite.bagOffer), shown in the bag until it's added. */
  offer?: StoreSite["bagOffer"];
  /** StoreSite.freeShipping: the bag shows how close the shopper is. */
  freeShipping?: FreeShipping | null;
  /** The countries the store delivers to, and whether the price has to be quoted. */
  delivery?: DeliveryOptions;
  /** The storefront has a code of its own to enter here (lib/bag-codes.ts). */
  codes?: boolean;
  children: React.ReactNode;
}) {
  const reservation = useRef<{ key: string; id: string } | null>(null);
  const scope = `${storeId}${storefrontId ? "-" + storefrontId : ""}${demo ? "-preview" : ""}`;
  const key = `veilcode-cart-v1-${scope}`,
    savedKey = `podstore-saved-v1-${scope}`,
    fromKey = `podstore-bag-from-${scope}`;
  const [items, setItems] = useState<CartSelection[]>([]),
    [saved, setSaved] = useState<string[]>([]),
    [ready, setReady] = useState(false),
    [opened, setOpened] = useState(false),
    [savedOpen, setSavedOpen] = useState(false),
    [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [reminder, setReminder] = useState(""),
    [alsoEmails, setAlsoEmails] = useState(false),
    [offersEmails, setOffersEmails] = useState(false),
    [announce, setAnnounce] = useState("");
  const lines = useRef<HTMLUListElement>(null),
    offerAdded = useRef(false);
  const clear = useCallback(() => {
    try {
      localStorage.removeItem(key);
    } catch {}
    setItems([]);
  }, [key]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setItems(readList(key, validLine, 20));
      setSaved(readList(savedKey, validId, 100));
      setReady(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [key, savedKey]);
  // A bag reminder email links back with ?bag=<checkout>: put those items back and open the bag.
  useEffect(() => {
    if (!ready || demo) return;
    const url = new URL(window.location.href);
    const bag = url.searchParams.get("bag");
    if (!bag || !/^[0-9a-f-]{36}$/i.test(bag)) return;
    url.searchParams.delete("bag");
    history.replaceState(null, "", url.toString());
    fetch(`/api/cart/restore?bag=${encodeURIComponent(bag)}&store=${encodeURIComponent(storeId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { items?: CartSelection[] } | null) => {
        const restored = (data?.items ?? []).filter(validLine);
        if (!restored.length) return;
        // So paying for it also ends any emails about the bag it came from.
        try { sessionStorage.setItem(fromKey, bag); } catch {}
        setItems((current) => {
          const next = [...current];
          for (const line of restored)
            if (!next.some((i) => i.productId === line.productId && i.variantId === line.variantId) && next.length < 20) next.push(line);
          return next;
        });
        setOpened(true);
      })
      .catch(() => {});
  }, [ready, demo, storeId, fromKey]);
  // The box for the shop's emails is only offered while the shop has a series on that writes to buyers.
  useEffect(() => {
    if (!opened || demo || !storefrontId) return;
    const asked = new AbortController();
    fetch(`/api/cart/follow-up?store=${encodeURIComponent(storeId)}&storefront=${encodeURIComponent(storefrontId)}`, { signal: asked.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { emails?: boolean } | null) => setOffersEmails(data?.emails === true))
      .catch(() => {});
    return () => asked.abort();
  }, [opened, demo, storeId, storefrontId]);
  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(key, JSON.stringify(items));
      localStorage.setItem(savedKey, JSON.stringify(saved));
    } catch {}
  }, [key, savedKey, items, saved, ready]);
  function add(product: SiteProduct, variantId?: string, quantity = 1) {
    const variant = variantId || product.variants[0]?.id || null;
    if (product.kind === "physical" && !variant) return;
    setItems((previous) => {
      const found = previous.find(
        (i) => i.productId === product.id && i.variantId === (product.kind === "digital" ? null : variant),
      );
      return found
        ? previous.map((i) =>
            i === found
              ? {
                  ...i,
                  quantity:
                    product.kind === "digital"
                      ? 1
                      : Math.min(10, i.quantity + quantity),
                }
              : i,
          )
        : previous.length >= 20
          ? previous
          : [
              ...previous,
              {
                productId: product.id,
                variantId: product.kind === "digital" ? null : variant,
                quantity: product.kind === "digital" ? 1 : quantity,
              },
            ];
    });
    setError("");
    setSavedOpen(false);
    setOpened(true);
    // The Pinterest tag (when the storefront has one and the shopper hasn't opted out); ids match the catalogue feed.
    if (!demo) {
      trackVisit("bag", product.id, { storeId, storefrontId: storefrontId ?? null });
      const chosen = product.variants.find((v) => v.id === variant);
      const unit = chosen?.price ?? product.price;
      // TikTok and Meta, when the storefront has them (lib/storefront-pixels.ts); events queue until a pixel loads.
      trackAds("AddToCart", { content_type: "product", currency: product.currency.toUpperCase(), value: unit != null ? (unit * (product.kind === "digital" ? 1 : quantity)) / 100 : undefined,
        contents: [{ content_id: (product.kind === "digital" ? null : variant) ?? product.id, content_name: product.name, quantity: product.kind === "digital" ? 1 : quantity, price: unit != null ? unit / 100 : 0 }] });
      trackPinterest("addtocart", pinterestCartData([{ product_id: (product.kind === "digital" ? null : variant) ?? product.id, product_name: product.name, product_price: unit != null ? unit / 100 : undefined, product_quantity: product.kind === "digital" ? 1 : quantity }], product.currency));
    }
  }
  const live = (id: string) => products.find((p) => p.id === id && (demo || !p.draft));
  const resolved = items.map((item, index) => {
    const product = live(item.productId);
    const variant = product?.variants.find((v) => v.id === item.variantId);
    return {
      item,
      index,
      product,
      variant,
      price:
        product?.kind === "physical"
          ? variant
            ? discountedUnit(
                variant.price,
                offerFor(product.offers ?? [], item.quantity),
              )
            : null
          : product?.price,
    };
  });
  const currencies = [
    ...new Set(
      resolved.filter((r) => r.product).map((r) => r.product!.currency),
    ),
  ];
  const total = resolved.reduce(
    (sum, r) => sum + (r.price ?? 0) * r.item.quantity,
    0,
  );
  const count = items.reduce((n, i) => n + i.quantity, 0);
  // The order bump: one live product the owner chose, until it's in the bag.
  const bump = offer ? live(offer.productId) : undefined;
  const hasOffer = canOffer(bump);
  const showBump = hasOffer && !items.some((i) => i.productId === bump.id);
  // Once it's added the offer leaves, so the keyboard moves on to the item that took its place.
  useEffect(() => {
    if (!offerAdded.current) return;
    offerAdded.current = false;
    const line = lines.current?.querySelector<HTMLElement>("li:last-child");
    line?.focus({ preventScroll: true });
    line?.scrollIntoView({ block: "nearest" });
  }, [items]);
  const hasPhysical = resolved.some((r) => r.product?.kind === "physical");
  const bagCode = useBagCode({ storeId, storefrontId, items, scope, enabled: codes && !demo, ready });
  const off = currencies.length === 1 ? bagCode.applied?.amount ?? 0 : 0;
  // A preview's bag can't check out, and its products may be unpublished, so nothing is quoted there.
  const shipping = useDelivery({
    storeId, storefrontId, options: delivery,
    items: !demo && opened && hasPhysical ? resolved.filter((r) => r.price != null).map((r) => r.item) : [],
  });
  const abroad = !!shipping.country && shipping.country !== "US";
  // The button names the amount only when the bag knows all of it: physical items need a delivery quote.
  const payable =
    currencies.length === 1 && resolved.every((r) => r.price != null) &&
    (shipping.active ? !!shipping.quote && currencies[0] === "usd" : !hasPhysical)
      ? total - off + (shipping.quote?.amount ?? 0)
      : null;
  async function checkout() {
    if (demo) return;
    setPending(true);
    setError("");
    const signature = JSON.stringify([items, bagCode.applied?.code ?? null]);
    if (reservation.current?.key !== signature)
      reservation.current = { key: signature, id: crypto.randomUUID() };
    continueVisit();
    try {
      trackAds("InitiateCheckout", { content_type: "product", contents: items.map((item) => ({ content_id: item.variantId ?? item.productId, quantity: item.quantity, price: 0 })) });
      let restored: string | null = null;
      try { restored = sessionStorage.getItem(fromKey); } catch {}
      const response = await fetch("/api/cart/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storeId,
          storefrontId,
          checkoutId: reservation.current.id,
          items,
          reminderEmail: reminder.trim() || undefined,
          ...(offersEmails && alsoEmails && reminder.trim() ? { marketing: true } : {}),
          ...(restored ? { restored } : {}),
          ...(shipping.active && shipping.country ? { country: shipping.country } : {}),
          ...(bagCode.applied ? { code: bagCode.applied.code } : {}),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409) {
          reservation.current = null;
          // The code may have ended since the bag was priced: price it again before the next try.
          if (bagCode.applied) bagCode.recheck();
        }
        throw new Error(result.error || "Checkout could not be opened.");
      }
      window.location.assign(result.url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Please try again.");
      setPending(false);
    }
  }
  const setQuantity = (index: number, quantity: number) =>
    setItems(items.map((x, i) => (i === index ? { ...x, quantity } : x)));
  const shop = useMemo(() => ({ storeId, base, storefrontId }), [storeId, base, storefrontId]);
  const savedProducts = saved.flatMap((id) => {
    const product = live(id);
    return product ? [product] : [];
  });
  const reminderField = (
    <div className="catalog-cart-reminder">
      <label>
        <span>Email me this bag if I don&apos;t finish <small>(optional)</small></span>
        <input
          type="email"
          autoComplete="email"
          inputMode="email"
          placeholder="you@example.com"
          maxLength={254}
          value={reminder}
          onChange={(e) => setReminder(e.target.value)}
          disabled={pending}
        />
      </label>
      {offersEmails && (
        <label className="catalog-cart-reminder-also">
          <input type="checkbox" checked={alsoEmails} onChange={(e) => setAlsoEmails(e.target.checked)} disabled={pending} />
          <span>Also email me about new products and offers. Unsubscribe any time.</span>
        </label>
      )}
      <small>{offersEmails && alsoEmails && !reminder.trim()
        ? "Add your email above, so we know where to write."
        : offersEmails && alsoEmails
        ? "If you're new to our list, we'll email you a link to confirm first."
        : "One reminder with a link back to these items, and nothing else."}</small>
    </div>
  );
  return (
    <ShopContext.Provider value={shop}>
    <ProductsContext.Provider value={products}>
    <Context.Provider
      value={{
        items,
        add,
        clear,
        demo,
        freeShipping,
        delivery,
        applyCode: bagCode.apply,
        addById: (id, variantId, quantity) => {
          const product = products.find((p) => p.id === id);
          if (product) add(product, variantId, quantity);
        },
        open: () => {
          setError("");
          setSavedOpen(false);
          setOpened(true);
        },
      }}
    >
      <SavedContext.Provider
        value={{
          ids: saved,
          has: (id) => saved.includes(id),
          toggle: (id) =>
            setSaved((list) =>
              list.includes(id) ? list.filter((x) => x !== id) : [id, ...list].slice(0, 100),
            ),
          open: () => {
            setOpened(false);
            setSavedOpen(true);
          },
        }}
      >
        {children}
        <Drawer
          open={opened}
          onClose={() => setOpened(false)}
          title={count ? `Your bag (${count})` : "Your bag"}
          className={`catalog-bag-drawer${hasOffer ? " has-offer" : ""}`}
          footer={
            items.length > 0 && (
              <>
                {currencies.length > 1 && (
                  <p role="alert" className="catalog-drawer-alert">
                    Choose items in the same currency for one checkout.
                  </p>
                )}
                {error && (
                  <p role="alert" className="catalog-drawer-alert">
                    {error}
                  </p>
                )}
                {freeShipping && !abroad && currencies.length === 1 && currencies[0] === "usd" &&
                  resolved.some((r) => r.product?.kind === "physical") && (
                    <FreeShippingProgress subtotal={total} goal={freeShipping} />
                  )}
                {bagCode.enabled && currencies.length === 1 && <BagCodeField state={bagCode} currency={currencies[0]} disabled={pending} />}
                <div className="catalog-cart-total">
                  <span>{off ? "Subtotal after code" : "Subtotal"}</span>
                  <strong>
                    {currencies.length === 1
                      ? money(total - off, currencies[0])
                      : "Multiple currencies"}
                  </strong>
                </div>
                {shipping.active && (
                  <div className="catalog-delivery">
                    <ShipToSelect delivery={shipping} />
                    <p aria-live="polite">
                      {shipping.loading ? "Checking the delivery price…"
                        : shipping.error ? <>{shipping.error} <button type="button" className="catalog-text-button" onClick={shipping.retry}>Try again</button></>
                          : shipping.quote ? <><span>{shipping.quote.minDays && shipping.quote.maxDays ? `Arrives in ${businessDays({ min: shipping.quote.minDays, max: shipping.quote.maxDays })}` : "Delivery"}</span><strong>{shipping.quote.amount ? money(shipping.quote.amount, "usd") : "Free"}</strong></>
                            : null}
                    </p>
                  </div>
                )}
                <small className="catalog-cart-note">
                  {bagCode.applied
                    ? `One code per order. ${shipping.active ? "Taxes are" : "Shipping and taxes are"} calculated at checkout.`
                    : shipping.active ? "Taxes and discount codes are calculated at checkout." : "Shipping, taxes and discount codes are calculated at checkout."}
                </small>
                {!demo && (hasOffer ? (
                  <details className="catalog-cart-reminder-more">
                    <summary>Email me this bag if I don&apos;t finish</summary>
                    {reminderField}
                  </details>
                ) : reminderField)}
                {demo && (
                  <p className="catalog-drawer-alert is-info" role="note">
                     Checkout is disabled in this showroom or preview. You can explore the bag without placing an order.
                  </p>
                )}
                <button
                  type="button"
                  className="catalog-button catalog-button-block"
                  disabled={
                    demo ||
                    pending ||
                    currencies.length !== 1 ||
                    resolved.some((r) => r.price == null) ||
                    // The buyer must see where it's going and what that costs before paying.
                    (shipping.active && (shipping.loading || !shipping.quote)) ||
                    bagCode.checking
                  }
                  onClick={checkout}
                >
                  <Lock size={16} />
                  {pending ? "Opening secure checkout…" : "Check out"}
                  {!pending && payable !== null && (
                    <>
                      <span aria-hidden="true">•</span>
                      <span>{money(payable, currencies[0])}</span>
                    </>
                  )}
                </button>
                <small className="catalog-cart-note catalog-cart-secure">
                  <Lock size={12} aria-hidden="true" /> Secure payment by Stripe.
                </small>
              </>
            )
          }
        >
          {hasOffer && <p className="catalog-sr" role="status">{announce}</p>}
          {!items.length ? (
            <div className="catalog-drawer-empty">
              <ShoppingBag size={36} strokeWidth={1.4} />
              <h3>Your bag is empty.</h3>
              <p>Find something you love and it will wait for you here.</p>
              <button type="button" className="catalog-button" onClick={() => setOpened(false)}>
                Continue shopping
              </button>
            </div>
          ) : (
            <>
            <ul className="catalog-cart-lines" ref={lines}>
              {resolved.map(({ item, index, product, variant, price }) => (
                <li key={`${item.productId}-${item.variantId}`} tabIndex={hasOffer ? -1 : undefined}>
                  <a className="catalog-cart-thumb" href={product?.href}>
                    {variant?.image || product?.image ? (
                      <Image src={variant?.image || product!.image!} alt="" width={88} height={110} unoptimized={demo} />
                    ) : (
                      <ShoppingBag size={22} />
                    )}
                  </a>
                  <div>
                    <div className="catalog-cart-line-top">
                      <strong>{product?.name ?? "No longer available"}</strong>
                      <span>
                        {price != null && product
                          ? money(price * item.quantity, product.currency)
                          : ""}
                      </span>
                    </div>
                    {variant && (product?.variants.length ?? 0) > 1 && <small>{variant.label}</small>}
                    {product?.kind === "digital" && <small>Digital download</small>}
                    {(price == null || !product) && <small>Remove this item to continue.</small>}
                    <div className="catalog-cart-line-actions">
                      {product?.kind === "physical" && (
                        <div className="catalog-quantity">
                          <button
                            type="button"
                            aria-label={`Reduce ${product.name} quantity`}
                            disabled={pending || item.quantity <= 1}
                            onClick={() => setQuantity(index, item.quantity - 1)}
                          >
                            <Minus size={14} />
                          </button>
                          <span aria-live="polite">{item.quantity}</span>
                          <button
                            type="button"
                            aria-label={`Increase ${product.name} quantity`}
                            disabled={pending || item.quantity >= 10}
                            onClick={() => setQuantity(index, item.quantity + 1)}
                          >
                            <Plus size={14} />
                          </button>
                        </div>
                      )}
                      <button
                        type="button"
                        className="catalog-text-button"
                        disabled={pending}
                        onClick={() => setItems(items.filter((_, i) => i !== index))}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            {showBump && (
              <BagOffer
                key={bump.id}
                product={bump}
                headline={offer?.headline}
                storeId={storeId}
                storefrontId={storefrontId}
                demo={demo}
                full={items.length >= 20}
                onAdd={(variantId) => {
                  offerAdded.current = true;
                  setAnnounce(`${bump.name} added to your bag.`);
                  add(bump, variantId);
                }}
              />
            )}
            </>
          )}
        </Drawer>
        <Drawer
          open={savedOpen}
          onClose={() => setSavedOpen(false)}
          title={savedProducts.length ? `Saved (${savedProducts.length})` : "Saved"}
        >
          {!savedProducts.length ? (
            <div className="catalog-drawer-empty">
              <Heart size={36} strokeWidth={1.4} />
              <h3>Nothing saved yet.</h3>
              <p>Tap the heart on any product to keep it here for later. Saved items stay on this device.</p>
              <button type="button" className="catalog-button" onClick={() => setSavedOpen(false)}>
                Start browsing
              </button>
            </div>
          ) : (
            <ul className="catalog-cart-lines">
              {savedProducts.map((product) => (
                <li key={product.id}>
                  <a className="catalog-cart-thumb" href={product.href}>
                    {product.image ? (
                      <Image src={product.image} alt="" width={88} height={110} unoptimized={demo} />
                    ) : (
                      <ShoppingBag size={22} />
                    )}
                  </a>
                  <div>
                    <div className="catalog-cart-line-top">
                      <a href={product.href}>
                        <strong>{product.name}</strong>
                      </a>
                      <span>{product.price != null ? money(product.price, product.currency) : ""}</span>
                    </div>
                    {product.tagline && <small>{product.tagline}</small>}
                    <div className="catalog-cart-line-actions">
                      {product.price != null &&
                        (product.variants.length > 1 ? (
                          <a className="catalog-text-button is-strong" href={product.href}>
                            Choose options <ArrowRight size={14} />
                          </a>
                        ) : (
                          <button type="button" className="catalog-text-button is-strong" onClick={() => add(product)}>
                            Add to bag <ArrowRight size={14} />
                          </button>
                        ))}
                      <button
                        type="button"
                        className="catalog-text-button"
                        onClick={() => setSaved((list) => list.filter((x) => x !== product.id))}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Drawer>
      </SavedContext.Provider>
    </Context.Provider>
    </ProductsContext.Provider>
    </ShopContext.Provider>
  );
}

export function SiteCartButton() {
  const cart = useStoreCart();
  if (!cart) return null;
  const count = cart.items.reduce((n, i) => n + i.quantity, 0);
  return (
    <button
      type="button"
      className="catalog-icon-button catalog-bag"
      data-live=""
      onClick={() => cart.open()}
      aria-label={`Open bag, ${count} ${count === 1 ? "item" : "items"}`}
    >
      <ShoppingBag size={20} />
      {count > 0 && <b className="catalog-count">{count}</b>}
    </button>
  );
}

export function SiteSavedButton() {
  const saved = useSavedItems();
  if (!saved) return null;
  return (
    <button
      type="button"
      className="catalog-icon-button"
      data-live=""
      onClick={() => saved.open()}
      aria-label={`Saved items, ${saved.ids.length}`}
    >
      <Heart size={20} />
      {saved.ids.length > 0 && <b className="catalog-count">{saved.ids.length}</b>}
    </button>
  );
}

/** The heart on a product: saves it on this device. Hidden where no shopper context exists (builder). */
export function SaveButton({ product, className = "" }: { product: SiteProduct; className?: string }) {
  const saved = useSavedItems();
  const cart = useStoreCart();
  if (!saved || (product.draft && !cart?.demo)) return null;
  const on = saved.has(product.id);
  return (
    <button
      type="button"
      className={`catalog-save ${on ? "is-on" : ""} ${className}`}
      data-live=""
      aria-pressed={on}
      aria-label={on ? `Remove ${product.name} from saved` : `Save ${product.name}`}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        saved.toggle(product.id);
      }}
    >
      <Heart size={18} fill={on ? "currentColor" : "none"} />
    </button>
  );
}

/** How far the bag's goods are from free shipping, as a sentence and a bar. */
function FreeShippingProgress({ subtotal, goal }: { subtotal: number; goal: FreeShipping }) {
  const left = leftForFreeShipping(subtotal, goal);
  const done = Math.min(100, Math.round((subtotal / goal.threshold) * 100));
  return (
    <div className="catalog-free-shipping" data-reached={left === 0 ? "" : undefined}>
      <p aria-live="polite">
        {left === 0 ? <>Your order ships <strong>free</strong>.</> : <>You&apos;re <strong>{money(left, "usd")}</strong> away from free shipping.</>}
      </p>
      <span className="catalog-free-shipping-bar" aria-hidden="true"><span style={{ width: `${done}%` }} /></span>
    </div>
  );
}
