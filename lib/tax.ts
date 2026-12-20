import "server-only";
import { getStripe } from "./stripe";
import { getSupabase } from "./supabase";
import { contextFromConnection, currentStripeConnection, stripeLivemode, stripeOptions } from "./payment-connections";
import { STORE_ID } from "./store-config";
import type { StripePaymentContext } from "./payment.types";

// Sales tax and VAT through Stripe Tax, on the store's own Stripe account. The owner turns on Stripe Tax
// in Stripe (business address and where they're registered), then opts in under Settings > Tax
// (stores.collect_tax). Checkout then adds tax on top of prices: Stripe works out what's due from the
// shopper's address and charges it only where the owner is registered.

export type TaxSetup = {
  /** Stripe Tax is set up on the account and can work out tax. */
  ready: boolean;
  /** What Stripe still needs before it can, such as the head office address. */
  missing: string[];
  /** Whether prices set up front are treated as tax-exclusive or inclusive by default. */
  defaultBehavior: string | null;
};

/** The account's Stripe Tax setup; not ready when Stripe can't be asked. */
export async function stripeTaxSetup(context: StripePaymentContext): Promise<TaxSetup> {
  try {
    const settings = await getStripe().tax.settings.retrieve({}, stripeOptions(context));
    return {
      ready: settings.status === "active",
      missing: settings.status_details?.pending?.missing_fields ?? [],
      defaultBehavior: settings.defaults?.tax_behavior ?? null,
    };
  } catch {
    console.warn("Could not read the Stripe Tax settings", { storeId: context.storeId });
    return { ready: false, missing: [], defaultBehavior: null };
  }
}

/** The Stripe account a workspace sells through, for Settings; null before it connects Stripe. */
export async function storeTaxContext(storeId: string): Promise<StripePaymentContext | null> {
  const connection = await currentStripeConnection(storeId);
  if (connection) return connection.status === "disconnected" ? null : contextFromConnection(connection);
  // The original store sells through the platform's own account.
  return storeId === STORE_ID ? { provider: "stripe", storeId, livemode: stripeLivemode(), connectionId: null, accountId: null } : null;
}

/** Whether the owner opted in to collecting tax. Reads the whole row, so it holds before the column exists. */
export async function collectsTax(storeId: string) {
  const { data, error } = await getSupabase().from("stores").select("*").eq("id", storeId).maybeSingle();
  if (error) throw new Error("Could not load the store's tax setting");
  return (data as { collect_tax?: boolean } | null)?.collect_tax === true;
}

/**
 * How a checkout should handle tax: null to leave it out. `storedPrices` says whether a price created
 * in advance (the digital checkout's) can carry tax, which needs the account's default tax behavior.
 */
export async function checkoutTax(context: StripePaymentContext): Promise<{ storedPrices: boolean } | null> {
  if (!(await collectsTax(context.storeId))) return null;
  const setup = await stripeTaxSetup(context);
  // Opted in but Stripe Tax isn't working: sell without tax rather than fail every checkout.
  if (!setup.ready) {
    console.warn("Tax is on but Stripe Tax isn't active; checking out without tax", { storeId: context.storeId });
    return null;
  }
  return { storedPrices: setup.defaultBehavior !== null };
}

/** Line prices and shipping rates built at checkout add tax on top. */
export const TAX_EXCLUSIVE = { tax_behavior: "exclusive" } as const;

/**
 * Stripe product tax codes, each checked against Stripe's own list. Sent with every taxed line, so tax
 * never depends on the preset category in the seller's Stripe settings (a seller who presets "software"
 * would otherwise have their bags taxed as software).
 */
export const TAX_CODES = {
  /** "General - Tangible Goods". */
  goods: "txcd_99999999",
  /** "Shipping". */
  shipping: "txcd_92010001",
  /** "Digital Books - downloaded - non subscription - with permanent rights": the guides, manuals and templates sold as downloads. */
  digital: "txcd_10302000",
} as const;

/** The code for one cart line, or nothing when tax is off. */
export const lineTaxCode = (tax: unknown, digital: boolean) => (tax ? { tax_code: digital ? TAX_CODES.digital : TAX_CODES.goods } : {});

type SessionAddress = { country?: string | null; state?: string | null } | null | undefined;
/**
 * Where the buyer is, for tax by place: the shipping address for goods (that's where tax applies), otherwise
 * the billing address Stripe collected. Two-letter codes only; anything else is left out.
 */
export function buyerLocation(session: { customer_details?: { address?: SessionAddress } | null; collected_information?: { shipping_details?: { address?: SessionAddress } | null } | null }, shipping?: SessionAddress) {
  const shipped = session.collected_information?.shipping_details?.address;
  const address = shipping?.country ? shipping : shipped?.country ? shipped : session.customer_details?.address;
  const country = typeof address?.country === "string" && /^[A-Z]{2}$/i.test(address.country) ? address.country.toUpperCase() : null;
  if (!country) return {};
  const state = typeof address?.state === "string" ? address.state.trim().toUpperCase() : "";
  return { buyer_country: country, ...(state && /^[A-Z0-9-]{1,6}$/.test(state) ? { buyer_region: state } : {}) };
}

/** The tax Stripe charged on a paid session, for the order record; only orders with tax carry it. */
export function taxColumns(session: { total_details?: { amount_tax?: number | null } | null }) {
  const tax = session.total_details?.amount_tax ?? 0;
  return Number.isSafeInteger(tax) && tax > 0 ? { tax_amount: tax } : {};
}
