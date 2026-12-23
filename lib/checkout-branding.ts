import "server-only";
import type Stripe from "stripe";
import { getEnv } from "./env";
import { iconVersion, type IconKind, type IconSource } from "./site-icons";
import { STORE_UUID } from "./storefront-paths";

// Stripe's payment page shows the name and logo of the Stripe account by default. One account can run several
// shops, so each checkout carries the name and icon of the shop the buyer is in. Stripe still prints the
// account's own business name in its terms and receipts; only the account's owner can change that, in Stripe.

export type CheckoutBrand = { name: string; icon?: { kind: IconKind; id: string; source: IconSource } };

export function brandingSettings({ name, icon }: CheckoutBrand): Stripe.Checkout.SessionCreateParams.BrandingSettings {
  const origin = getEnv().APP_URL.replace(/\/+$/, "");
  // Stripe downloads the icon, so it needs a public address.
  const reachable = icon && STORE_UUID.test(icon.id) && /^https:\/\//.test(origin) && !/\/\/localhost/.test(origin);
  return {
    display_name: name,
    ...(reachable ? { icon: { type: "url" as const, url: `${origin}/api/site-icon/${icon.kind}/${icon.id}/${iconVersion(icon.source)}/192` } } : {}),
  };
}

/** Opens a shopper's checkout under their shop's name. Branding never costs a sale: if Stripe refuses it, the checkout opens without. */
export async function createBrandedSession(
  stripe: Stripe, brand: CheckoutBrand, params: Stripe.Checkout.SessionCreateParams, options: Stripe.RequestOptions & { idempotencyKey: string },
) {
  if (!brand.name.trim()) return stripe.checkout.sessions.create(params, options);
  try {
    return await stripe.checkout.sessions.create({ ...params, branding_settings: brandingSettings(brand) }, options);
  } catch (cause) {
    // Any refused request is tried plain once: the message for a bad picture doesn't always name the field.
    const { type, param, message } = (cause ?? {}) as { type?: string; param?: string; message?: string };
    if (type !== "StripeInvalidRequestError") throw cause;
    console.warn("Stripe refused the shop's checkout branding", { param, message });
    return stripe.checkout.sessions.create(params, { ...options, idempotencyKey: `${options.idempotencyKey}-plain` });
  }
}
