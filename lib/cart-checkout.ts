import "server-only";
import { createHash } from "node:crypto";
import { getSupabase } from "./supabase";
import { publicSiteUrl } from "./site-domains";
import { getEnv } from "./env";
import { getStripe } from "./stripe";
import { getStore, getPublishedProductById, snapshotProduct } from "./catalog";
import { paymentContext, stripeOptions } from "./payment-connections";
import { createBrandedSession } from "./checkout-branding";
import { siteIconSource } from "./site-icons";
import { checkoutEstimate } from "./delivery-days";
import { checkoutTax, lineTaxCode, TAX_CODES, TAX_EXCLUSIVE } from "./tax";
import { stockProblem } from "./stock";
import { publishedSite } from "./store-sites";
import { assertDownloadAvailable } from "./product-files";
import { findCheckout, bindCheckoutSession } from "./checkout";
import { HttpError } from "./http";
import { STORE_UUID } from "./storefront-paths";
import { parseStorePolicies } from "./store-policies";
import {
  discountedUnit,
  offerFor,
  parseStorePage,
  storePageReadiness,
  type QuantityOffer,
} from "./store-page";
import { variantLabel, storefrontMediaBase } from "./storefront";
import { shipsFree } from "./free-shipping";
import { inCountry, isShipCountry, parseShippingSettings, settingsFor, shipsTo } from "./shipping-countries";
import { quoteShipping, type QuoteLine } from "./shipping-quote";
import { bagCode, checkoutCloses, CODE_RESERVATION, priceCode, type BagCode } from "./bag-codes";
import type { CartSelection, CartSnapshot } from "./cart-types";
import type { Checkout, PhysicalSnapshot } from "./catalog.types";

export function parseCartItems(value: unknown): CartSelection[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 20)
    throw new HttpError(400, "Choose between 1 and 20 items for your bag.");
  const seen = new Set<string>();
  return value
    .map((v) => {
      if (
        !v ||
        typeof v !== "object" ||
        typeof v.productId !== "string" ||
        !/^[a-z0-9][a-z0-9-]{0,99}$/i.test(v.productId) ||
        (v.variantId !== null &&
          (typeof v.variantId !== "string" || !STORE_UUID.test(v.variantId))) ||
        !Number.isInteger(v.quantity) ||
        v.quantity < 1 ||
        v.quantity > 10
      )
        throw new HttpError(
          400,
          "A bag item is invalid. Refresh your selection.",
        );
      const key = `${v.productId}:${v.variantId}`;
      if (seen.has(key))
        throw new HttpError(400, "Combine repeated items into one quantity.");
      seen.add(key);
      return {
        productId: v.productId,
        variantId: v.variantId,
        quantity: v.quantity,
      };
    })
    .sort((a, b) =>
      `${a.productId}:${a.variantId}`.localeCompare(
        `${b.productId}:${b.variantId}`,
      ),
    );
}
export async function startCartCheckout(
  storeId: unknown,
  checkoutId: unknown,
  rawItems: unknown,
  storefrontId?: unknown,
  /** Prefills Stripe's email field when the shopper gave one for a bag reminder. */
  customerEmail?: string | null,
  /** Where the shopper said it's going (lib/shipping-countries.ts); the United States when unsaid. */
  rawCountry?: unknown,
  /** A code from the bag's own box (lib/bag-codes.ts). A code for everything also works on Stripe's own page. */
  rawCode?: unknown,
) {
  const { requireFeature } = await import("./platform-features");
  await requireFeature("storefronts");
  await (await import('./billing-access')).requireGrowAccess(String(storeId));
  if (
    typeof storeId !== "string" ||
    !STORE_UUID.test(storeId) ||
    typeof checkoutId !== "string" ||
    !STORE_UUID.test(checkoutId)
  )
    throw new HttpError(400, "Refresh your bag and try again.");
  if (
    storefrontId !== undefined &&
    (typeof storefrontId !== "string" || !STORE_UUID.test(storefrontId))
  )
    throw new HttpError(400, "Choose a valid storefront.");
  const site = await publishedSite(storeId, storefrontId as string | undefined);
  if (!site) throw new HttpError(404, "This storefront is not available.");
  if (site.checkoutEnabled === false) throw new HttpError(409, "This is a showroom. Checkout is disabled.");
  const country = isShipCountry(rawCountry) ? rawCountry : "US";
  // Checked on every press, so a code that ended or changed since the bag was opened is refused here.
  const code: BagCode | null = rawCode ? await bagCode(storeId, site, rawCode) : null;
  const items = parseCartItems(rawItems),
    requestHash = createHash("sha256")
      // The country is part of the request: it sets the delivery price and the address Stripe accepts.
      .update(JSON.stringify({ storefrontId: site.id, items, ...(country === "US" ? {} : { country }),
        ...(code ? { code: [code.code, code.percent_off, code.amount_off, code.scope, code.collection_id, code.product_ids, code.endsAt] } : {}) }))
      .digest("hex");
  const context = await paymentContext(storeId),
    options = stripeOptions(context),
    stripe = getStripe();
  let checkout = await findCheckout(checkoutId, storeId);
  const same = (c: Checkout) =>
    c.cart_snapshot?.requestHash === requestHash &&
    c.cart_snapshot?.storefrontId === site.id &&
    (c.payment_connection_id ?? null) === context.connectionId &&
    c.checkout_origin === new URL(getEnv().APP_URL).origin;
  if (checkout && !same(checkout))
    throw new HttpError(
      409,
      "Your bag or payment account changed. Please try checkout again.",
    );
  if (checkout?.stripe_session_id) {
    const existing = await stripe.checkout.sessions.retrieve(
      checkout.stripe_session_id,
      {},
      options,
    );
    if (existing.status !== "open" || !existing.url)
      throw new HttpError(
        409,
        "This checkout ended. Please open a new checkout.",
      );
    return existing.url;
  }
  if (checkout && code && Date.now() - Date.parse(checkout.created_at) > CODE_RESERVATION)
    throw new HttpError(409, "Your checkout took too long to open. Please try again.");
  if (!checkout) {
    const store = await getStore(storeId),
      db = getSupabase();
    const snapshot: CartSnapshot = {
      version: 1,
      storefrontId: site.id,
      requestHash,
      brand: site.name,
      supportEmail: store.support_email,
      currency: "",
      shippingAmount: 0,
      physical: null,
      lines: [],
    };
    const physical: PhysicalSnapshot = {
      brand: { name: site.name, supportEmail: store.support_email },
      currency: "usd",
      items: [],
      shippingOptions: [],
    };
    const settings = parseShippingSettings(store.shipping_settings);
    // Priced live by the supplier abroad, and in the US when the store or a product chose that; otherwise the store's rates.
    let live = country !== "US" || settings.usLive;
    const quoteLines: QuoteLine[] = [];
    const shippingProfiles = new Set<string>();
    let minDays = 1,
      maxDays = 1,
      processingMin = 0,
      processingMax = 0;
    for (const item of items) {
      const p = await getPublishedProductById(item.productId);
      if (
        !p ||
        p.store_id !== storeId ||
        !site.productIds.includes(p.id) ||
        p.storefront_id !== site.id
      )
        throw new HttpError(
          409,
          "An item is no longer available from this store.",
        );
      if (snapshot.currency && snapshot.currency !== p.currency)
        throw new HttpError(
          400,
          "Choose products in one currency for this checkout.",
        );
      snapshot.currency = p.currency;
      if (p.kind === "digital") {
        if (
          item.variantId !== null ||
          item.quantity !== 1 ||
          !p.price_amount ||
          !p.storage_path ||
          !p.download_filename
        )
          throw new HttpError(
            400,
            "Digital downloads can be purchased once per order.",
          );
        await assertDownloadAvailable(
          p.storage_path,
          "This download is temporarily unavailable.",
        );
        snapshot.lines.push({
          productId: p.id,
          variantId: null,
          name: p.name,
          label: "Digital download",
          quantity: 1,
          unitAmount: p.price_amount,
          image: null,
          digital: snapshotProduct(p),
        });
      } else {
        if (p.currency !== "usd" || !p.shipping_profile_id)
          throw new HttpError(
            409,
            "Shipping is not available for this product and currency.",
          );
        let offers: QuantityOffer[] = [];
        try {
          const page = parseStorePage(p.page, storeId, p.id);
          const hero = page.sections.find((s) => s.type === "hero");
          if (hero?.type === "hero") offers = hero.data.offers;
          // Publishing checked the photos (hero or variant); checkout needs the hero and buy box.
          if (storePageReadiness(page, true).length) throw Error();
          const policies = parseStorePolicies(p.policies);
          processingMin = Math.max(processingMin, policies.processingDays.min);
          processingMax = Math.max(processingMax, policies.processingDays.max);
        } catch {
          throw new HttpError(
            409,
            "This product’s delivery information is being updated.",
          );
        }
        if (!item.variantId)
          throw new HttpError(
            400,
            "Choose a product option before checking out.",
          );
        const { data: v, error } = await db
          .from("product_variants")
          .select("*")
          .eq("id", item.variantId)
          .eq("product_id", p.id)
          .eq("store_id", storeId)
          .eq("active", true)
          .maybeSingle();
        if (error)
          throw new HttpError(503, "Product options could not be checked.");
        if (!v)
          throw new HttpError(409, "A selected option is no longer available.");
        // Counted stock (lib/stock.ts): no more than are left.
        const short = stockProblem(
          v,
          item.quantity,
          [p.name, variantLabel(v.options)].filter(Boolean).join(" - "),
        );
        if (short) throw new HttpError(409, short);
        const unitAmount = discountedUnit(
          v.price_amount,
          offerFor(offers, item.quantity),
        );
        const label = variantLabel(v.options),
          image = v.image_path?.startsWith(`${storeId}/${p.id}/`)
            ? storefrontMediaBase() + v.image_path
            : null;
        snapshot.lines.push({
          productId: p.id,
          variantId: v.id,
          name: p.name,
          label,
          quantity: item.quantity,
          unitAmount,
          image,
          digital: null,
        });
        physical.items.push({
          productId: p.id,
          variantId: v.id,
          name: p.name,
          variantLabel: label,
          sku: v.sku,
          unitAmount,
          quantity: item.quantity,
          imagePath: v.image_path,
          supplierUrl: v.supplier_url,
          supplierSku: v.supplier_sku,
        });
        quoteLines.push({ name: p.name, profileId: p.shipping_profile_id, quantity: item.quantity, supplierSku: v.supplier_sku, supplierUrl: v.supplier_url, us: p.us_shipping });
        const rule = settingsFor(settings, p.us_shipping);
        if (rule.usLive || rule.usFree) live = true;
        if (!live && !shippingProfiles.has(p.shipping_profile_id)) {
          const { data: rates, error } = await db
            .from("shipping_rates")
            .select("*")
            .eq("store_id", storeId)
            .eq("profile_id", p.shipping_profile_id)
            .eq("market", "US")
            .eq("currency", "usd")
            .eq("active", true)
            .order("amount");
          if (error) throw new HttpError(503, "Shipping could not be checked.");
          const rate = rates?.[0];
          if (!rate)
            throw new HttpError(
              409,
              "Delivery is not available for an item in your bag.",
            );
          snapshot.shippingAmount += rate.amount;
          minDays = Math.max(minDays, rate.min_days);
          maxDays = Math.max(maxDays, rate.max_days);
          shippingProfiles.add(p.shipping_profile_id);
        }
      }
    }
    const amount = snapshot.lines.reduce(
      (n, l) => n + l.unitAmount * l.quantity,
      0,
    );
    // The Free-shipping goal app: the bag's goods reached the storefront's amount (lib/free-shipping.ts).
    // The goal is a US offer; delivery abroad is free only where the store says so (lib/shipping-quote.ts).
    const free = country === "US" && snapshot.currency === "usd" && shipsFree(amount, site.freeShipping);
    if (physical.items.length) {
      const offered = shipsTo(settings);
      if (!offered.includes(country))
        throw new HttpError(409, `This store doesn't deliver to ${inCountry(country)}.`);
      // A store that delivers abroad records where each order was meant to go.
      if (offered.length > 1) physical.country = country;
      if (live) {
        const quote = await quoteShipping(storeId, country, quoteLines, settings, free);
        snapshot.shippingAmount = quote.amount;
        minDays = quote.minDays ?? 0;
        maxDays = quote.maxDays ?? 0;
      }
    }
    if (free) snapshot.shippingAmount = 0;
    if (physical.items.length) {
      physical.shippingOptions = [
        {
          rateId: free ? "cart-free" : "cart-standard",
          name: free || (live && !snapshot.shippingAmount) ? "Free shipping" : "Standard delivery",
          amount: snapshot.shippingAmount,
          minDays,
          maxDays,
        },
      ];
      physical.processingDays = { min: processingMin, max: processingMax };
      snapshot.physical = physical;
    }
    if (code) snapshot.discount = { code: code.code, amount: priceCode(code, site, snapshot.lines, snapshot.currency), endsAt: code.endsAt,
      // Only while the store still takes payments with the Stripe account the code was made in.
      ...(code.promotion && code.promotion.accountId === context.accountId && code.promotion.livemode === context.livemode ? { promotionId: code.promotion.id } : {}) };
    if (
      !Number.isSafeInteger(amount) ||
      amount < 50 ||
      amount + snapshot.shippingAmount > 99999999
    )
      throw new HttpError(
        400,
        "This order total is outside the supported range.",
      );
    const primary = snapshot.lines.find((l) => !l.digital) ?? snapshot.lines[0];
    const product = await getPublishedProductById(primary.productId);
    if (!product || product.store_id !== storeId)
      throw new HttpError(409, "Refresh your bag before checking out.");
    const reservation = {
      id: checkoutId,
      store_id: storeId,
      product_id: primary.productId,
      product_slug: product.slug,
      kind: physical.items.length
        ? ("physical" as const)
        : ("digital" as const),
      variant_id: primary.variantId,
      quantity: primary.quantity,
      physical_snapshot: snapshot.physical,
      product_snapshot: primary.digital,
      stripe_price_id: null,
      stripe_session_id: null,
      amount,
      currency: snapshot.currency,
      cart_snapshot: snapshot,
      ...(code ? { discount_code: code.code } : {}),
      payment_connection_id: context.connectionId,
      checkout_origin: new URL(getEnv().APP_URL).origin,
    };
    const saved = await db
      .from("checkouts")
      .insert(reservation)
      .select("*")
      .single();
    if (saved.error && saved.error.code !== "23505")
      throw new HttpError(503, "Your checkout could not be reserved.");
    checkout = saved.data ?? (await findCheckout(checkoutId, storeId));
    if (!checkout || !same(checkout))
      throw new HttpError(409, "Your bag changed. Please try again.");
  }
  const s = checkout.cart_snapshot!,
    shipping = s.physical?.shippingOptions[0],
    base = await publicSiteUrl(storeId, s.storefrontId),
    // Sales tax and VAT on top of prices, when the owner collects it (lib/tax.ts).
    tax = await checkoutTax(context),
    taxed = tax ? TAX_EXCLUSIVE : {};
  // A code for everything goes in as itself, so Stripe counts the use. Any other is worked out above and given to
  // Stripe as a coupon for this one checkout, named after the code.
  const promotionId = s.discount?.promotionId;
  const coupon = s.discount && !promotionId
    ? await stripe.coupons.create(
        { duration: "once", name: s.discount.code, amount_off: s.discount.amount, currency: s.currency, max_redemptions: 1, metadata: { app: "veilcode-cart", store_id: storeId, checkout_id: checkout.id } },
        { ...options, idempotencyKey: `cart-code-${checkout.id}` },
      ).catch(() => { throw new HttpError(503, "Your code couldn't be added just now. Please try again."); })
    : null;
  const session = await createBrandedSession(
    stripe,
    { name: s.brand, ...(site.id ? { icon: { kind: "site" as const, id: site.id, source: siteIconSource(site) } } : {}) },
    {
      mode: "payment",
      line_items: s.lines.map((l) => ({
        quantity: l.quantity,
        price_data: {
          currency: s.currency,
          unit_amount: l.unitAmount,
          ...taxed,
          product_data: {
            name: l.name,
            ...lineTaxCode(tax, !!l.digital),
            metadata: {
              store_id: storeId,
              product_id: l.productId,
              variant_id: l.variantId ?? "",
            },
            ...(l.label ? { description: l.label } : {}),
            ...(l.image ? { images: [l.image] } : {}),
          },
        },
      })),
      ...(shipping
        ? {
            shipping_address_collection: { allowed_countries: [isShipCountry(s.physical?.country) ? s.physical.country : "US"] },
            shipping_options: [
              {
                shipping_rate_data: {
                  type: "fixed_amount",
                  display_name: shipping.name,
                  fixed_amount: {
                    amount: shipping.amount,
                    currency: s.currency,
                  },
                  ...checkoutEstimate(shipping, s.physical?.processingDays),
                  metadata: { rate_id: shipping.rateId },
                  ...taxed,
                  ...(tax ? { tax_code: TAX_CODES.shipping } : {}),
                },
              },
            ],
          }
        : {}),
      ...(s.discount
        ? { discounts: [promotionId ? { promotion_code: promotionId } : { coupon: coupon!.id }], expires_at: checkoutCloses(checkout.created_at, s.discount.endsAt) }
        : { allow_promotion_codes: true }),
      ...(tax ? { automatic_tax: { enabled: true } } : {}),
      ...(customerEmail ? { customer_email: customerEmail } : {}),
      client_reference_id: checkout.id,
      metadata: {
        app: "veilcode-cart",
        ...(s.storefrontId ? { storefront_id: s.storefrontId } : {}),
        store_id: storeId,
        checkout_id: checkout.id,
        product_id: checkout.product_id,
        ...(s.discount ? { discount_code: s.discount.code } : {}),
      },
      success_url: `${base}/order?ref=${checkout.id}`,
      cancel_url: `${base}/shop`,
      after_expiration: { recovery: { enabled: false } },
      allowed_payment_method_types: ["card"],
    },
    { ...options, idempotencyKey: `cart-${checkout.id}` },
  ).catch((cause) => {
    // Stripe has its own say on its codes: the last use may have just gone in another checkout.
    if (promotionId && (cause as { type?: string }).type === "StripeInvalidRequestError") throw new HttpError(409, `${s.discount!.code} can't be used any more. Take it out of your bag to check out.`);
    throw cause;
  });
  if (!session.url)
    throw new HttpError(503, "Secure checkout could not be opened.");
  await bindCheckoutSession(checkout.id, session.id, storeId);
  // The code may have been stopped while this was opening, too late for lib/bag-codes.ts to find and close it.
  if (s.discount) {
    try { await bagCode(storeId, site, s.discount.code); }
    catch (ended) {
      await stripe.checkout.sessions.expire(session.id, {}, options).catch(() => {});
      throw ended;
    }
  }
  return session.url;
}
