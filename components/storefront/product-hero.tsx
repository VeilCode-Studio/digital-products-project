"use client";

import Image from "next/image";
import { galleryFor } from "@/lib/product-gallery";
import { useStoreCart } from "../catalog/store-cart";
import { useEffect, useMemo, useRef, useState } from "react";
import { trackAds } from "./tiktok";
import { ChevronLeft, ChevronRight, Lock, Minus, Play, Plus, Truck } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { OPEN_CART_EVENT } from "./cart-button";
import { discountedUnit, isAnimatedImage, MAX_OFFER_QUANTITY, offerFor, type Media, type QuantityOffer } from "@/lib/store-page";
import { StockAlertForm } from "./stock-alert-form";
import type { PublicOption, PublicShipping, PublicVariant } from "@/lib/storefront";
import { StoreIcon, badgeIcon } from "./icons";
import { StoreVideo } from "./store-video";
import { ProductGoodToKnow, ProductSave } from "../catalog/product-extras";
import { shipsFree, type FreeShipping } from "@/lib/free-shipping";
import { inCountry, US_ONLY, type DeliveryOptions } from "@/lib/shipping-countries";
import { ShipToSelect, useDelivery, useShipTo } from "./delivery";
import { copyFor, destinationIn, fitsDestination } from "@/lib/shipping-copy";
import { arrivalDays, businessDays, type DayRange } from "@/lib/delivery-days";

type Props = {
  productId: string; name: string; headline: string; subheadline: string; tagline: string;
  currency: string; media: Media[]; highlights: string[]; badges: string[];
  variants: PublicVariant[]; options: PublicOption[]; shipping: PublicShipping[];
  mediaBase: string; draft: boolean;
  /** Where the store delivers, for a single-product store; a storefront's comes from the bag. */
  delivery?: DeliveryOptions; storeId?: string; storefrontId?: string;
  /** Business days to prepare an order, from the store's policies; without them no arrival date is shown. */
  processing?: DayRange | null;
  /** Bundle tiers from the hero section; checkout applies the same discount on the server. */
  offers: QuantityOffer[];
  /** The reviews section's average, shown under the title and linking to it. */
  rating: { average: number; count: number } | null;
  /** The variant to show first: a link's ?variant=<id>, when it names one of these. */
  initialVariant?: string;
  /** A single-product store's free-shipping goal; storefront products use their storefront's, from the bag. */
  freeShipping?: FreeShipping | null;
  /** With the Back-in-stock alerts app, sold-out options ask for an email: the workspace it belongs to. */
  stockAlertsStore?: string | null;
};

const COLOR_WORDS: Record<string, string> = {
  black: "#111111", white: "#f7f7f7", grey: "#9a9a9a", gray: "#9a9a9a", silver: "#c9ccd1", red: "#d93a3a",
  pink: "#f4a7c0", rose: "#e8a2a8", blue: "#3466d6", navy: "#1d2a4d", green: "#3e9a5a", sage: "#a3b18a",
  yellow: "#f3cf3a", orange: "#f08a2c", purple: "#7e57c2", lilac: "#c6b2e3", beige: "#dccbb0", cream: "#f3ead7",
  brown: "#7a5134", gold: "#d4af37", nude: "#e3bfa3", teal: "#2a9d8f", mint: "#a8e6cf",
};
/** A swatch colour for a colour name, or null to show a text chip instead. */
function swatch(value: string) {
  const words = value.toLowerCase().split(/[\s/-]+/);
  for (const word of words.reverse()) if (COLOR_WORDS[word]) return COLOR_WORDS[word];
  return null;
}

function money(amount: number, currency: string) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: amount % 100 ? 2 : 0 }).format(amount / 100);
}

function addBusinessDays(from: Date, days: number) {
  const date = new Date(from);
  let added = 0;
  while (added < days) {
    date.setDate(date.getDate() + 1);
    if (date.getDay() !== 0 && date.getDay() !== 6) added++;
  }
  return date;
}

function StarRow({ rating }: { rating: number }) {
  const filled = Math.round(rating);
  return <span className="st-stars" role="img" aria-label={`Rated ${rating} out of 5`}>
    {[1, 2, 3, 4, 5].map((star) => <span key={star} aria-hidden className={star <= filled ? "is-on" : ""}>★</span>)}
  </span>;
}

export function ProductHero(props: Props) {
  const siteCart=useStoreCart();
  // Inside a storefront the buy button fills the bag. A shared draft preview has a demo bag (checkout off);
  // the owner's own draft preview keeps the direct test checkout.
  const inBag = !!siteCart && (!props.draft || siteCart.demo);
  const { variants, options, currency, shipping } = props;
  const [selected, setSelected] = useState<Record<string, string>>(() => (variants.find((item) => item.id === props.initialVariant) ?? variants.find((item) => !item.soldOut) ?? variants[0])?.options ?? {});
  const [quantity, setQuantity] = useState(1);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [arrival, setArrival] = useState("");
  const [barVisible, setBarVisible] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const buyRef = useRef<HTMLDivElement>(null);
  // The cart renders inside the store's themed root so its colours and fonts carry over.
  const rootRef = useRef<HTMLElement | null>(null);
  // One reservation per selection: retries reuse it, a new variant or quantity starts a new one.
  const reservation = useRef<{ key: string; id: string } | null>(null);

  const variant = useMemo(
    () => variants.find((item) => options.every((option) => item.options[option.name] === selected[option.name])) ?? null,
    [variants, options, selected],
  );

  // Gallery: hero media first, then any variant photo that is not already shown.
  const gallery = useMemo(() => {
    const list: Media[] = [...props.media];
    for (const item of variants) {
      if (item.image && !list.some((entry) => entry.path === item.image)) list.push({ path: item.image, kind: "image", alt: `${props.name} – ${item.label}`, poster: null });
    }
    return list;
  }, [props.media, props.name, variants]);
  // Photos linked to a colour (or any option value) lead the gallery while it is chosen; every other
  // photo stays in the thumbnails so shoppers can browse them all.
  const slides = useMemo(() => galleryFor(gallery, selected), [gallery, selected]);
  const linked = !!slides[0]?.forOption && selected[slides[0].forOption.name] === slides[0].forOption.value;
  const [slide, setSlide] = useState(0);
  const trackRef = useRef<HTMLDivElement>(null);

  function goTo(index: number) {
    const track = trackRef.current;
    if (!track || !slides.length) return;
    const next = (index + slides.length) % slides.length;
    track.scrollTo({ left: next * track.clientWidth, behavior: "smooth" });
    setSlide(next);
  }

  function choose(name: string, value: string) {
    const next = { ...selected, [name]: value };
    // If that combination does not exist, keep the new choice and pick the closest variant that has it.
    const exact = variants.find((item) => options.every((option) => item.options[option.name] === next[option.name]));
    const fallback = exact ?? variants.find((item) => item.options[name] === value);
    const resolved = fallback ? { ...fallback.options } : next;
    setSelected(resolved);
    // A low-stock option takes no more than are left.
    if (fallback?.left) setQuantity((count) => Math.min(count, fallback.left!));
  }

  // After a choice, show its photos from the start, or jump to the variant's own photo.
  const shown = slides.map((entry) => entry.path).join("|");
  const chosenImage = variant?.image ?? null;
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) { firstRun.current = false; return; }
    const index = linked ? 0 : chosenImage ? slides.findIndex((entry) => entry.path === chosenImage) : -1;
    if (index >= 0) goTo(index);
    else if (slide >= slides.length) goTo(0);
    // goTo and slide are read fresh; only a new set of photos or a new variant photo moves the gallery.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown, chosenImage]);

  function available(name: string, value: string) {
    return variants.some((item) => !item.soldOut && item.options[name] === value && options.every((option) => option.name === name || item.options[option.name] === selected[option.name]));
  }

  const variantId = variant && !variant.soldOut ? variant.id : null;
  // Where the store delivers beyond its own US rates, this product is priced for the chosen country.
  const deliveryOptions = siteCart?.delivery ?? props.delivery ?? US_ONLY;
  const delivery = useDelivery({
    storeId: props.storeId ?? "", storefrontId: props.storefrontId,
    options: deliveryOptions,
    items: !props.draft && variantId ? [{ productId: props.productId, variantId, quantity }] : [],
  });
  const own = [...shipping].sort((a, b) => a.amount - b.amount)[0];
  // The merchant's own words about US shipping only show to someone buying for the US. A draft shows them all.
  const shipCountry = useShipTo(props.storeId ?? "", props.draft ? US_ONLY : deliveryOptions);
  const destination = destinationIn(deliveryOptions, shipCountry);
  const abroad = shipCountry !== "US";
  const badges = props.badges.filter((badge) => fitsDestination(badge, destination));
  const highlights = props.highlights.filter((item) => fitsDestination(item, destination));
  const subheadline = copyFor(props.subheadline, destination);
  // From ordering to arrival. A quote already includes the processing time; the store's own rate is transit only.
  const quoted = delivery.quote;
  const days = delivery.active
    ? quoted?.minDays && quoted.maxDays ? { min: quoted.minDays, max: quoted.maxDays } : null
    : abroad ? null : arrivalDays(own, props.processing);
  const minDays = days?.min, maxDays = days?.max;

  useEffect(() => {
    if (minDays === undefined || maxDays === undefined) return;
    const format = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric" });
    const now = new Date();
    // Computed on the device so the dates use the shopper's own calendar and time zone.
    const id = requestAnimationFrame(() => setArrival(`${format.format(addBusinessDays(now, minDays))} – ${format.format(addBusinessDays(now, maxDays))}`));
    return () => cancelAnimationFrame(id);
  }, [minDays, maxDays]);

  useEffect(() => {
    const node = buyRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => setBarVisible(!entry.isIntersecting && entry.boundingClientRect.top < 0));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // The header's shop button asks for the cart; cancelling the event tells it not to follow its link.
  useEffect(() => {
    rootRef.current = buyRef.current?.closest<HTMLElement>(".st") ?? null;
    const open = (event: Event) => { event.preventDefault(); setCartOpen(true); };
    window.addEventListener(OPEN_CART_EVENT, open);
    return () => window.removeEventListener(OPEN_CART_EVENT, open);
  }, []);

  async function buy() {
    if (!variant || variant.soldOut || pending) return;
    if (inBag) { siteCart.addById(props.productId,variant.id,quantity); return; }
    if (awaitingPrice) return;
    setPending(true);
    setError("");
    const country = delivery.active ? delivery.country : null;
    const key = `${variant.id}:${quantity}:${country ?? ""}`;
    if (reservation.current?.key !== key) reservation.current = { key, id: crypto.randomUUID() };
    const charged = discountedUnit(variant.price, offerFor(props.offers, quantity));
    trackAds("InitiateCheckout", {
      content_type: "product", currency: props.currency.toUpperCase(), value: (charged * quantity) / 100,
      contents: [{ content_id: props.productId, content_name: props.name, quantity, price: charged / 100 }],
    }, reservation.current.id);
    try {
      const response = await fetch("/api/checkout/physical", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ productId: props.productId, variantId: variant.id, quantity, checkoutId: reservation.current.id, ...(country ? { country } : {}) }),
      });
      const body = await response.json().catch(() => ({}));
      if (response.status === 409) reservation.current = null;
      if (!response.ok || typeof body.url !== "string") throw new Error(body.error || "Checkout is unavailable right now. Please try again.");
      window.location.assign(body.url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Checkout is unavailable right now.");
      setPending(false);
    }
  }

  const price = variant?.price ?? Math.min(...variants.map((item) => item.price));
  const offer = offerFor(props.offers, quantity);
  const unit = discountedUnit(price, offer);
  const compareAt = variant?.compareAt ?? null;
  const saving = compareAt ? Math.round((1 - price / compareAt) * 100) : 0;
  const freeShipping = shipping.some((rate) => rate.amount === 0);
  // The Free-shipping goal app (lib/free-shipping.ts). In a storefront the bag decides, so the line names
  // the amount; a single-product store's order is this one, so it says when the quantity reaches it.
  const goal = currency === "usd" && !freeShipping ? (props.freeShipping ?? siteCart?.freeShipping ?? null) : null;
  const cheapestShipping = [...shipping].sort((a, b) => a.amount - b.amount)[0];
  const thumb = variant?.image ?? slides.find((entry) => entry.kind === "image")?.path;
  const total = unit * quantity;
  const reachesGoal = !!goal && !inBag && !!variant && shipsFree(total, goal);
  // Delivery as this buyer will pay it: the quote for their country, or the store's cheapest US rate.
  const shipTo = inCountry(delivery.country ?? "US");
  const awaitingPrice = delivery.active && !delivery.quote;
  const shipAmount = delivery.active ? delivery.quote?.amount ?? null : freeShipping ? 0 : cheapestShipping?.amount ?? null;
  // The next bundle tier the shopper could reach, for the cart's nudge.
  const nextOffer = [...props.offers].sort((a, b) => a.quantity - b.quantity).find((tier) => tier.quantity > quantity && tier.percentOff > (offer?.percentOff ?? 0)) ?? null;
  const label = inBag ? "Add to bag" : props.draft ? "Buy now (test)" : "Buy now";
  // The total sits in its own keyed span so it replays a small pop whenever quantity or variant changes it.
  const out = !!variant?.soldOut;
  // Low stock caps the quantity; above that, checkout checks the count.
  const most = Math.min(MAX_OFFER_QUANTITY, variant?.left ?? MAX_OFFER_QUANTITY);
  const cta = pending ? "Opening secure checkout…" : !variant ? "Unavailable" : out ? "Sold out"
    : <>{label}<span className="st-cta-total" key={total}>{money(total, currency)}</span></>;

  return (
    <section className="st-hero" id="buy" aria-label={props.name} data-edit="type:hero">
      <div className="st-shell st-hero-grid">
        <div className="st-gallery" data-edit="media">
          <div className="st-gallery-main">
            <div className="st-gallery-track" ref={trackRef} onScroll={(event) => {
              const track = event.currentTarget;
              const index = Math.round(track.scrollLeft / Math.max(track.clientWidth, 1));
              if (index !== slide) setSlide(index);
            }}>
              {slides.map((entry, index) => (
                <div className="st-gallery-slide" key={entry.path} aria-hidden={index !== slide}>
                  {entry.kind === "video"
                    ? <StoreVideo src={props.mediaBase + entry.path} poster={entry.poster && props.mediaBase + entry.poster} label={entry.alt || props.name} active={index === slide} sound />
                    : <Image src={props.mediaBase + entry.path} alt={entry.alt || props.name} fill sizes="(max-width: 960px) 100vw, 52vw" preload={index === 0} unoptimized={isAnimatedImage(entry.path)} />}
                </div>
              ))}
            </div>
            {saving > 0 && <span className="st-sale-pill">Save {saving}%</span>}
            {slides.length > 1 && <>
              <button type="button" className="st-gallery-arrow prev" onClick={() => goTo(slide - 1)} aria-label="Previous image"><ChevronLeft size={20} /></button>
              <button type="button" className="st-gallery-arrow next" onClick={() => goTo(slide + 1)} aria-label="Next image"><ChevronRight size={20} /></button>
              <span className="st-gallery-count" aria-live="polite">{slide + 1} / {slides.length}</span>
            </>}
          </div>
          {slides.length > 1 && (
            <div className="st-thumbs" role="tablist" aria-label="Product images">
              {slides.map((entry, index) => (
                <button type="button" role="tab" aria-selected={index === slide} key={entry.path} className="st-thumb" onClick={() => goTo(index)} aria-label={entry.kind === "video" ? `Play video ${index + 1}` : `Show image ${index + 1}`}>
                  {entry.kind === "video"
                    ? <>{entry.poster && <Image src={props.mediaBase + entry.poster} alt="" fill sizes="80px" />}<span className="st-thumb-video"><Play size={14} fill="currentColor" aria-hidden /></span></>
                    : <Image src={props.mediaBase + entry.path} alt="" fill sizes="80px" unoptimized={isAnimatedImage(entry.path)} />}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="st-buybox" ref={buyRef}>
          {props.tagline && <p className="st-eyebrow" data-edit="product">{props.tagline}</p>}
          <h1 className="st-title" data-edit="product">{props.name}</h1>
          {props.rating && <a className="st-rating-link" href="#reviews"><StarRow rating={props.rating.average} /><span>{props.rating.average.toFixed(1)} · {props.rating.count} review{props.rating.count === 1 ? "" : "s"}</span></a>}
          {props.headline && <p className="st-hero-headline">{props.headline}</p>}
          <div className="st-price-row" data-edit="product">
            <span className="st-price">{variant ? "" : "From "}{money(price, currency)}</span>
            {compareAt && <span className="st-compare"><span className="sr-only">Previously </span><s>{money(compareAt, currency)}</s></span>}
            {saving > 0 && <span className="st-save">You save {money(compareAt! - price, currency)}</span>}
          </div>
          {subheadline && <p className="st-sub">{subheadline}</p>}
          {highlights.length > 0 && (
            <ul className="st-highlights">{highlights.map((item) => <li key={item}><StoreIcon name="check" size={18} />{item}</li>)}</ul>
          )}

          {options.map((option) => {
            const colour = /^colou?r$/i.test(option.name);
            return (
              <fieldset className="st-option" key={option.name}>
                <legend>{option.name}: <strong>{selected[option.name]}</strong></legend>
                <div className={colour ? "st-swatches" : "st-chips"}>
                  {option.values.map((value) => {
                    const fill = colour ? swatch(value) : null;
                    const active = selected[option.name] === value;
                    const open = available(option.name, value);
                    return (
                      <button type="button" key={value} aria-pressed={active} data-unavailable={!open || undefined}
                        className={fill ? "st-swatch" : "st-chip"} onClick={() => choose(option.name, value)}
                        aria-label={fill ? `${option.name} ${value}` : undefined} title={fill ? value : undefined}>
                        {fill ? <span style={{ background: fill }} /> : value}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            );
          })}

          {props.offers.length > 0 && variant && (
            <fieldset className="st-offers">
              <legend>Bundle and save</legend>
              {[{ quantity: 1, percentOff: 0, label: "" }, ...props.offers].map((tier) => {
                const each = discountedUnit(price, tier.percentOff ? tier : null);
                const active = tier.percentOff ? offer?.quantity === tier.quantity : !offer;
                return <button type="button" key={tier.quantity} className="st-offer" aria-pressed={active} onClick={() => setQuantity(tier.quantity)}>
                  <span className="st-offer-name"><strong>{tier.quantity === 1 ? "1 item" : `Buy ${tier.quantity}`}</strong>
                    {tier.percentOff > 0 && <span className="st-offer-save">Save {tier.percentOff}%</span>}
                    {tier.label && <span className="st-offer-tag">{tier.label}</span>}</span>
                  <span className="st-offer-price"><strong>{money(each * tier.quantity, currency)}</strong>{tier.quantity > 1 && <span>{money(each, currency)} each</span>}</span>
                </button>;
              })}
            </fieldset>
          )}

          <div className="st-buy-row">
            <div className="st-qty" role="group" aria-label="Quantity">
              <button type="button" onClick={() => setQuantity((value) => Math.max(1, value - 1))} disabled={quantity <= 1} aria-label="Decrease quantity"><Minus size={16} /></button>
              <output aria-live="polite">{quantity}</output>
              <button type="button" onClick={() => setQuantity((value) => Math.min(most, value + 1))} disabled={quantity >= most} aria-label="Increase quantity"><Plus size={16} /></button>
            </div>
            <button type="button" className="st-button st-buy" onClick={buy} disabled={!variant || out || pending || (!inBag && awaitingPrice)}>{cta}</button>
            {!props.draft && <ProductSave id={props.productId} name={props.name} />}
          </div>
          {variant && (out || variant.left) ? <p className="st-stock" data-out={out || undefined} aria-live="polite">{out ? (props.stockAlertsStore && !props.draft ? "Sold out." : "Sold out. Choose another option, or check back soon.") : `Only ${variant.left} left`}</p> : null}
          {variant && out && props.stockAlertsStore && !props.draft && <StockAlertForm storeId={props.stockAlertsStore} productId={props.productId} variantId={variant.id} label={variant.label} />}
          {variant && quantity > 1 && <p className="st-offer-total" aria-live="polite">{quantity} × {money(unit, currency)} = <strong>{money(total, currency)}</strong>{offer && <> · you save {money((price - unit) * quantity, currency)}</>}</p>}
          {error && <p className="st-error" role="alert">{error}</p>}

          {cheapestShipping && (
            <div className="st-delivery" data-edit="shipping">
              <Truck size={20} strokeWidth={1.75} aria-hidden />
              <div>
                <strong>{delivery.active
                  ? delivery.loading ? "Checking the delivery price…"
                    : delivery.error ? delivery.error
                      : shipAmount === 0 ? `Free shipping to ${shipTo}`
                        : goal && shipTo === "the United States" ? `Free US shipping over ${money(goal.threshold, currency)}`
                          : shipAmount !== null ? `Shipping ${money(shipAmount, currency)} to ${shipTo}` : "Delivery is priced at checkout"
                  : abroad ? `Choose an available option to see delivery to ${inCountry(shipCountry)}`
                  : freeShipping || reachesGoal ? `Free shipping to the US${reachesGoal ? " on this order" : ""}` : goal ? `Free US shipping over ${money(goal.threshold, currency)}` : `Shipping from ${money(cheapestShipping.amount, currency)} to the US`}</strong>
                {days && <span>{arrival ? `Estimated delivery ${arrival}` : `Usually arrives in ${businessDays(days)}`}</span>}
                {(delivery.active || abroad) && <ShipToSelect delivery={delivery} />}
                {delivery.error && <button type="button" className="catalog-text-button" onClick={delivery.retry}>Try again</button>}
              </div>
            </div>
          )}

          {badges.length > 0 && (
            <ul className="st-badges">{badges.map((badge) => <li key={badge}><StoreIcon name={badgeIcon(badge)} size={18} />{badge}</li>)}</ul>
          )}
          <ProductGoodToKnow kind="physical" />
        </div>
      </div>

      <div className={`st-sticky-bar${barVisible ? " visible" : ""}`} aria-hidden={!barVisible}>
        <div className="st-shell st-sticky-inner">
          {thumb && <span className="st-sticky-thumb"><Image src={props.mediaBase + thumb} alt="" fill sizes="48px" unoptimized={isAnimatedImage(thumb)} /></span>}
          <span className="st-sticky-text"><strong>{props.name}</strong><span>{variant?.label ? `${variant.label} · ` : ""}{quantity > 1 ? `${quantity} × ` : ""}{money(unit, currency)}</span></span>
          <button type="button" className="st-button" onClick={buy} disabled={!variant || out || pending} tabIndex={barVisible ? 0 : -1}>{cta}</button>
        </div>
      </div>

      <Dialog open={cartOpen} onOpenChange={(open) => setCartOpen(open)}>
        <DialogContent container={rootRef} className="st-cart">
          <DialogHeader className="st-cart-head">
            <DialogTitle>Your cart</DialogTitle>
            <DialogDescription>{quantity} item{quantity === 1 ? "" : "s"} · ships to {shipTo === "the United States" ? "the US" : shipTo}</DialogDescription>
          </DialogHeader>
          {variant ? <>
            <div className="st-cart-item">
              {thumb && <span className="st-cart-thumb"><Image src={props.mediaBase + thumb} alt="" fill sizes="88px" unoptimized={isAnimatedImage(thumb)} /></span>}
              <div className="st-cart-info">
                <strong>{props.name}</strong>
                {variant.label && <span>{variant.label}</span>}
                <span>{money(unit, currency)} each{offer && <> <s>{money(price, currency)}</s></>}</span>
                <div className="st-qty st-cart-qty" role="group" aria-label="Quantity">
                  <button type="button" onClick={() => setQuantity((value) => Math.max(1, value - 1))} disabled={quantity <= 1} aria-label="Decrease quantity"><Minus size={14} /></button>
                  <output aria-live="polite">{quantity}</output>
                  <button type="button" onClick={() => setQuantity((value) => Math.min(most, value + 1))} disabled={quantity >= most} aria-label="Increase quantity"><Plus size={14} /></button>
                </div>
              </div>
              <strong className="st-cart-line" key={total}>{money(total, currency)}</strong>
            </div>
            {options.length > 0 && <a className="st-cart-edit" href="#buy" onClick={() => setCartOpen(false)}>Change {options.map((option) => option.name.toLowerCase()).join(" or ")}</a>}
            {nextOffer && <p className="st-cart-nudge">Add {nextOffer.quantity - quantity} more to save {nextOffer.percentOff}% on every item.</p>}
            <dl className="st-cart-sums">
              <div><dt>Subtotal</dt><dd>{money(price * quantity, currency)}</dd></div>
              {offer && <div className="is-saving"><dt>Bundle discount ({offer.percentOff}%)</dt><dd>−{money((price - unit) * quantity, currency)}</dd></div>}
              {cheapestShipping && <div><dt>Shipping</dt><dd>{shipAmount === null ? "Checking…" : shipAmount === 0 ? "Free" : delivery.active ? money(shipAmount, currency) : `From ${money(shipAmount, currency)}`}</dd></div>}
              <div className="st-cart-total"><dt>Total</dt><dd>{money(total, currency)}{cheapestShipping && shipAmount !== 0 && <span> + shipping</span>}</dd></div>
            </dl>
            {error && <p className="st-error" role="alert">{error}</p>}
            {delivery.active && <ShipToSelect delivery={delivery} />}
            <button type="button" className="st-button st-cart-checkout" onClick={buy} disabled={out || pending || (!inBag && awaitingPrice)}>
              {pending ? "Opening secure checkout…" : <>{props.draft ? "Checkout (test)" : "Checkout"}<span className="st-cta-total" key={total}>{money(total, currency)}</span></>}
            </button>
            <p className="st-cart-secure"><Lock size={14} aria-hidden /> Secure checkout with Stripe</p>
          </> : <p className="st-cart-empty">That combination isn&apos;t available. <a href="#buy" onClick={() => setCartOpen(false)}>Choose another option</a>.</p>}
        </DialogContent>
      </Dialog>
    </section>
  );
}
