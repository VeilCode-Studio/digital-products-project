import "server-only";
import { getSupabase } from "./supabase";
import { getStripe } from "./stripe";
import { getEnv } from "./env";
import { creditedLink } from "./short-links";
import { HttpError } from "./http";
import { checkoutDestination } from "./domains";
import { getPublishedProductById, getStore } from "./catalog";
import { bindCheckoutSession, findCheckout } from "./checkout";
import { paymentContext, stripeOptions } from "./payment-connections";
import { checkoutTax, lineTaxCode, TAX_CODES, TAX_EXCLUSIVE } from "./tax";
import { stockProblem } from "./stock";
import { parseBrand, statementSuffix, type Brand } from "./store-themes";
import { createBrandedSession } from "./checkout-branding";
import { brandIconSource } from "./site-icons";
import { checkoutEstimate } from "./delivery-days";
import { discountedUnit, offerFor, parseStorePage, storePageReadiness, type QuantityOffer } from "./store-page";
import { parseStorePolicies, storeReadinessProblems } from "./store-policies";
import { publicOptions, storefrontMediaBase, variantLabel } from "./storefront";
import { shipsFree, type FreeShipping } from "./free-shipping";
import { inCountry, isShipCountry, parseShippingSettings, ruleRates, settingsFor, shipsTo, type ShipCountry } from "./shipping-countries";
import { quoteShipping } from "./shipping-quote";
import { shopperApps } from "./workspace-apps";
import type { SitePlace } from "./visitor";
import type { AdAttribution, Checkout, PhysicalSnapshot, ProductVariant, ShippingRate } from "./catalog.types";

// Checkout for physical single-product stores. Every amount comes from the database: the browser
// only says which product, variant, and quantity. The reservation freezes what was charged and
// promised (items, shipping options, brand) so fulfilment never depends on later edits.

export const MAX_QUANTITY = 10;
/** Stripe Checkout accepts at most five shipping options. */
const MAX_SHIPPING_OPTIONS = 5;

export type PhysicalCheckoutRequest = {
  productId: string; variantId: string; quantity: number; checkoutId: string;
  /** Ad attribution from the request, once the product's store is known; null when the shopper opted out (lib/tiktok.ts). */
  attribution?: (place: SitePlace) => AdAttribution | null;
  /** The short link the shopper arrived through (lib/short-links.ts), when there was one. */
  linkSlug?: string | null;
  /** Where the shopper said it's going (lib/shipping-countries.ts); the United States when unsaid. */
  country?: ShipCountry;
};

export { statementSuffix };

async function loadVariant(productId: string, variantId: string, storeId: string) {
  const { data, error } = await getSupabase().from("product_variants").select("*")
    .eq("store_id", storeId).eq("product_id", productId).eq("id", variantId).eq("active", true).maybeSingle();
  if (error) throw new Error("Could not load variant");
  return data as ProductVariant | null;
}

async function loadRates(profileId: string, storeId: string) {
  const { data, error } = await getSupabase().from("shipping_rates").select("*")
    .eq("store_id", storeId).eq("profile_id", profileId).eq("market", "US").eq("active", true).order("position");
  if (error) throw new Error("Could not load shipping rates");
  return ((data ?? []) as ShippingRate[]).filter((rate) => rate.currency === "usd").slice(0, MAX_SHIPPING_OPTIONS);
}

function sameRequest(checkout: Checkout, input: PhysicalCheckoutRequest, connectionId: string | null) {
  return checkout.kind === "physical" && checkout.product_id === input.productId && checkout.variant_id === input.variantId &&
    checkout.quantity === input.quantity && !!checkout.physical_snapshot && (checkout.payment_connection_id ?? null) === connectionId &&
    (checkout.physical_snapshot.country ?? "US") === (input.country ?? "US");
}

export async function startPhysicalCheckout(input: PhysicalCheckoutRequest) {
  if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > MAX_QUANTITY) throw new HttpError(400, `Choose a quantity from 1 to ${MAX_QUANTITY}.`);
  const product = await getPublishedProductById(input.productId);
  if (!product || product.kind !== "physical") throw new HttpError(404, "This product is not available.");
  await (await import("./storefront-checkout")).requireStorefrontCheckout(product.store_id, product.storefront_id);
  if(product.storefront_id)await (await import('./billing-access')).requireGrowAccess(product.store_id);
  const storeId = product.store_id;
  const stripe = getStripe();
  const context = await paymentContext(storeId);
  const options = stripeOptions(context);

  let checkout = await findCheckout(input.checkoutId, storeId);
  if (checkout && !sameRequest(checkout, input, context.connectionId)) throw new HttpError(409, "Your selection changed. Please press Buy again.");
  if (checkout?.stripe_session_id) {
    const existing = await stripe.checkout.sessions.retrieve(checkout.stripe_session_id, {}, options);
    if (existing.status !== "open" || !existing.url) throw new HttpError(409, "This checkout has ended. Please press Buy again.");
    return existing.url;
  }

  if (!product || product.kind !== "physical" || product.status !== "published" || !product.page || !product.shipping_profile_id || product.currency !== "usd") {
    throw new HttpError(404, "This product is not available.");
  }

  if (!checkout) {
    let brand;
    let pageProblems: string[];
    let offers: QuantityOffer[] = [];
    let goal: FreeShipping | undefined;
    try {
      const page = parseStorePage(product.page, product.store_id, product.id);
      // Publishing checked the photos (hero or variant); checkout needs the hero and buy box.
      pageProblems = storePageReadiness(page, true);
      const hero = page.sections.find((section) => section.type === "hero" && section.enabled);
      if (hero?.type === "hero") offers = hero.data.offers;
      goal = page.freeShipping;
      brand = parseBrand(product.brand, product.store_id, product.id);
    } catch {
      throw new HttpError(503, "This store is being updated. Please try again shortly.");
    }
    const [variant, savedRates] = await Promise.all([loadVariant(product.id, input.variantId, storeId), loadRates(product.shipping_profile_id, storeId)]);
    // With free US delivery, the product's cheapest option at no charge.
    const rates = ruleRates(savedRates, product.us_shipping);
    if (!variant) throw new HttpError(409, "That option is no longer available. Please reload the page.");
    // Counted stock (lib/stock.ts): no more than are left.
    const short = stockProblem(variant, input.quantity, variantLabel(variant.options ?? {}) || product.name);
    if (short) throw new HttpError(409, short);
    if (!rates.length) throw new HttpError(503, "Shipping is temporarily unavailable for this product.");
    // A store takes payments only once it is complete, policies included.
    // A storefront product without its own support email uses the workspace's, as its storefront does.
    if (!brand.supportEmail && product.storefront_id) brand = { ...brand, supportEmail: (await getStore(storeId)).support_email?.trim() || null };
    const problems = storeReadinessProblems({ pageProblems, activeVariants: 1, usRates: rates.length, supportEmail: brand.supportEmail, policies: product.policies });
    if (problems.length) {
      console.warn("Checkout refused: store is not ready", { productId: product.id, problems });
      throw new HttpError(503, "This store is being updated. Please try again shortly.");
    }

    const { data: siblings, error: siblingError } = await getSupabase().from("product_variants").select("options")
      .eq("store_id", storeId).eq("product_id", product.id).eq("active", true);
    if (siblingError) throw new Error("Could not load variants");
    const order = publicOptions((siblings ?? []) as Pick<ProductVariant, "options">[]).map((option) => option.name);

    const country = input.country ?? "US";
    const settings = settingsFor(parseShippingSettings((await getStore(storeId))?.shipping_settings), product.us_shipping);
    const offered = shipsTo(settings);
    if (!offered.includes(country)) throw new HttpError(409, `This store doesn't deliver to ${inCountry(country)}.`);
    // A bundle tier the quantity reaches discounts every unit; the browser's own maths is never trusted.
    const offer = offerFor(offers, input.quantity);
    const unitAmount = discountedUnit(variant.price_amount, offer);
    // The Free-shipping goal app: an order whose goods reach the store's amount gets its cheapest rate free.
    const free = country === "US" && !!goal && !product.storefront_id && shipsFree(unitAmount * input.quantity, goal) && (await shopperApps(storeId)).includes("free_shipping");
    // Priced live by the supplier abroad, and in the US when the store chose that: one delivery option.
    const quote = country !== "US" || settings.usLive
      ? await quoteShipping(storeId, country, [{ name: product.name, profileId: product.shipping_profile_id, quantity: input.quantity, supplierSku: variant.supplier_sku, supplierUrl: variant.supplier_url }], settings, free)
      : null;
    const cheapest = rates.reduce((low, rate) => (rate.amount < low.amount ? rate : low), rates[0]);
    const snapshot: PhysicalSnapshot = {
      brand: { name: brand.name || product.name, supportEmail: brand.supportEmail },
      currency: product.currency,
      items: [{
        productId: product.id, variantId: variant.id, name: product.name, variantLabel: variantLabel(variant.options ?? {}, order),
        sku: variant.sku, unitAmount, quantity: input.quantity, imagePath: variant.image_path,
        ...(offer ? { listUnitAmount: variant.price_amount, percentOff: offer.percentOff } : {}),
        supplierUrl: variant.supplier_url, supplierSku: variant.supplier_sku,
      }],
      shippingOptions: quote
        ? [{ rateId: "supplier", name: free || !quote.amount ? "Free shipping" : "Standard delivery", amount: free ? 0 : quote.amount, minDays: quote.minDays ?? 0, maxDays: quote.maxDays ?? 0 }]
        : rates.map((rate) => free && rate.id === cheapest.id
          ? { rateId: rate.id, name: rate.amount === 0 ? rate.name : "Free shipping", amount: 0, minDays: rate.min_days, maxDays: rate.max_days }
          : { rateId: rate.id, name: rate.name, amount: rate.amount, minDays: rate.min_days, maxDays: rate.max_days }),
      ...(offered.length > 1 ? { country } : {}),
      // The ship-by promise for this order; the readiness check above has validated the policies.
      processingDays: parseStorePolicies(product.policies).processingDays,
    };
    const credited = await creditedLink(input.linkSlug, { storeId, storefrontId: product.storefront_id ?? null });
    const reservation = {
      id: input.checkoutId, store_id: storeId, product_id: product.id, product_slug: product.slug, kind: "physical" as const,
      variant_id: variant.id, quantity: input.quantity, physical_snapshot: snapshot,
      amount: unitAmount * input.quantity, currency: product.currency,
      stripe_price_id: null, product_snapshot: null, stripe_session_id: null,
      payment_connection_id: context.connectionId, checkout_origin: new URL(getEnv().APP_URL).origin,
      // Only kept when the store measures ads with a pixel, and only until the purchase is sent.
      attribution: brand.tiktokPixelId || brand.metaPixelId ? input.attribution?.({ storeId, storefrontId: product.storefront_id ?? null }) ?? null : null,
      ...(credited ? { link_slug: credited } : {}),
    };
    const { data, error } = await getSupabase().from("checkouts").insert(reservation).select("*").single();
    if (error && error.code !== "23505") throw new Error("Could not reserve checkout");
    checkout = (data as Checkout | null) ?? await findCheckout(input.checkoutId, storeId);
    if (!checkout || !sameRequest(checkout, input, context.connectionId)) throw new HttpError(409, "Please press Buy again.");
  }

  const snapshot = checkout.physical_snapshot!;
  const item = snapshot.items[0];
  const image = item.imagePath ? storefrontMediaBase() + item.imagePath : null;
  const suffix = statementSuffix(snapshot.brand.name);
  const destination = await checkoutDestination({ ...product, slug: checkout.product_slug });
  const appUrl = destination.origin;
  // Eight letters derived from the random UUID, stable across Stripe retries.
  const tag = checkout.id.replace(/-/g, "").slice(0, 8).replace(/[0-9a-f]/gi, (digit) => String.fromCharCode(97 + parseInt(digit, 16)));

  // Sales tax and VAT on top of prices, when the owner collects it (lib/tax.ts).
  const tax = await checkoutTax(context);
  const taxed = tax ? TAX_EXCLUSIVE : {};
  let look: Partial<Brand> = {};
  try { look = parseBrand(product.brand, storeId, product.id); } catch { /* The name saved with the order is enough. */ }
  const session = await createBrandedSession(stripe, {
    name: snapshot.brand.name, icon: { kind: "store", id: product.id, source: brandIconSource(look, product.name) },
  }, {
    mode: "payment", ui_mode: "hosted_page", adaptive_pricing: { enabled: false },
    line_items: [{
      quantity: item.quantity,
      price_data: {
        currency: snapshot.currency, unit_amount: item.unitAmount, ...taxed,
        product_data: {
          name: item.name,
          ...lineTaxCode(tax, false),
          ...(item.variantLabel || item.percentOff ? { description: [item.variantLabel, item.percentOff ? `Bundle of ${item.quantity}: ${item.percentOff}% off each` : ""].filter(Boolean).join(" · ") } : {}),
          ...(image ? { images: [image] } : {}),
          metadata: { product_id: item.productId, variant_id: item.variantId },
        },
      },
    }],
    shipping_address_collection: { allowed_countries: [isShipCountry(snapshot.country) ? snapshot.country : "US"] },
    shipping_options: snapshot.shippingOptions.map((option) => ({
      shipping_rate_data: {
        type: "fixed_amount", display_name: option.name,
        fixed_amount: { amount: option.amount, currency: snapshot.currency },
        ...checkoutEstimate(option, snapshot.processingDays),
        metadata: { rate_id: option.rateId },
        ...taxed,
        ...(tax ? { tax_code: TAX_CODES.shipping } : {}),
      },
    })),
    ...(tax ? { automatic_tax: { enabled: true } } : {}),
    phone_number_collection: { enabled: true },
    custom_text: {
      shipping_address: { message: isShipCountry(snapshot.country) ? `Delivering to ${inCountry(snapshot.country)}. To send it somewhere else, go back and choose another country.` : "We currently ship to addresses in the United States." },
      submit: { message: "You'll get an order confirmation by email, and a tracking link once your order ships." },
    },
    ...(suffix ? { payment_intent_data: { statement_descriptor_suffix: suffix } } : {}),
    // An unpaid session expires after 24 hours; Stripe then offers a recovery link for 30 days
    // (lib/abandoned.ts). No consent_collection: Stripe refuses promotional consent for this account's
    // country and fails the whole session, so recovery is recorded without an email.
    after_expiration: { recovery: { enabled: true, allow_promotion_codes: false } },
    // Shoppers can type a discount code (lib/discount-codes.ts); Stripe checks it is live and has uses left.
    allow_promotion_codes: true,
    client_reference_id: checkout.id,
    metadata: { app: "veilcode-store", kind: "physical", checkout_id: checkout.id, product_id: checkout.product_id, store_id: storeId },
    // The reference lets the thank-you page report this purchase to the store's ad pixel.
    success_url: new URL(`${destination.base}/thank-you?ref=${checkout.id}`, appUrl).toString(),
    cancel_url: new URL(`${destination.base}?checkout=cancelled`, appUrl).toString(),
    integration_identifier: `veilcode-store-${tag}`,
  }, { ...options, idempotencyKey: `checkout-${checkout.id}` });
  if (!session.url) throw new Error("Stripe checkout URL missing");
  await bindCheckoutSession(checkout.id, session.id, storeId);
  return session.url;
}
