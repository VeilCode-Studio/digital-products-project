import "server-only";
import type Stripe from "stripe";
import { getStripe } from "./stripe";
import { getSupabase } from "./supabase";
import { HttpError } from "./http";
import { stripeOptions } from "./payment-connections";
import { storeTaxContext } from "./tax";
import type { StripePaymentContext } from "./payment.types";
import { EU_COUNTRIES, REGISTRATION_KINDS, US_STATES, placeName, type RegistrationKind, type TaxRegistration } from "./tax-shared";

// Setting up Stripe Tax on the merchant's own Stripe account from PodStore, the way Shopify does it:
// a business address, then the places they're registered. Stripe only charges tax where a registration
// is active, so a merchant who adds none sells without tax. PodStore never registers or files for them.

export type HeadOffice = { line1: string; line2: string; city: string; state: string; postal_code: string; country: string };
export type TaxOverview = {
  connected: boolean;
  livemode: boolean;
  ready: boolean;
  missing: string[];
  headOffice: HeadOffice | null;
  /** "exclusive" means tax goes on top of prices; null until it's chosen. */
  behavior: string | null;
  registrations: TaxRegistration[];
  /** Stripe couldn't be asked just now. */
  unavailable: boolean;
};

const TYPE_LABELS: Record<string, string> = {
  state_sales_tax: "Sales tax", standard: "VAT", oss_union: "EU One Stop Shop", oss_non_union: "EU One Stop Shop (non-EU business)",
  simplified: "Simplified", province_standard: "Provincial", ioss: "Import One Stop Shop",
};

/** "Texas · Sales tax", "Ireland · EU One Stop Shop": the same words for a registration whichever way it arrives. */
function describe(country: string, countryOptions: unknown) {
  const options = (countryOptions as Record<string, { type?: string; state?: string } | undefined> | null)?.[country.toLowerCase()];
  const region = country === "US" ? options?.state ?? null : null;
  const kind = TYPE_LABELS[options?.type ?? ""] ?? "Registration";
  const tax = ["CA", "AU", "NZ"].includes(country) ? kind.replace("VAT", "GST") : kind;
  return { region, label: `${placeName(country, region)} · ${tax}` };
}

function shape(registration: Stripe.Tax.Registration): TaxRegistration {
  const { region, label } = describe(registration.country, registration.country_options);
  const status = String(registration.status);
  return {
    id: registration.id, country: registration.country, region, label,
    status: status === "active" || status === "scheduled" ? status : "expired",
    since: registration.active_from, until: registration.expires_at,
  };
}

async function listAll(context: StripePaymentContext) {
  const rows: Stripe.Tax.Registration[] = [];
  for await (const registration of getStripe().tax.registrations.list({ status: "all", limit: 100 }, stripeOptions(context))) {
    rows.push(registration);
    if (rows.length >= 500) break;
  }
  return rows;
}

export async function taxOverview(storeId: string): Promise<TaxOverview> {
  const context = await storeTaxContext(storeId);
  const empty: TaxOverview = { connected: !!context, livemode: context?.livemode ?? false, ready: false, missing: [], headOffice: null, behavior: null, registrations: [], unavailable: false };
  if (!context) return empty;
  try {
    const [settings, registrations] = await Promise.all([getStripe().tax.settings.retrieve({}, stripeOptions(context)), listAll(context)]);
    const address = settings.head_office?.address;
    return {
      ...empty,
      ready: settings.status === "active",
      missing: settings.status_details?.pending?.missing_fields ?? [],
      headOffice: address ? { line1: address.line1 ?? "", line2: address.line2 ?? "", city: address.city ?? "", state: address.state ?? "", postal_code: address.postal_code ?? "", country: address.country ?? "" } : null,
      behavior: settings.defaults?.tax_behavior ?? null,
      registrations: registrations.map(shape).filter((r) => r.status !== "expired").sort((a, b) => a.label.localeCompare(b.label)),
    };
  } catch {
    console.warn("Could not read Stripe Tax for the tax page", { storeId });
    return { ...empty, unavailable: true };
  }
}

async function requireContext(storeId: string) {
  const context = await storeTaxContext(storeId);
  if (!context) throw new HttpError(409, "Connect Stripe first: tax is worked out on your own Stripe account.");
  return context;
}

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** The business address Stripe Tax needs, and tax added on top of prices unless the merchant already chose. */
export async function saveHeadOffice(storeId: string, body: Record<string, unknown>) {
  const context = await requireContext(storeId);
  const address = {
    line1: text(body.line1, 200), line2: text(body.line2, 200), city: text(body.city, 100),
    state: text(body.state, 100), postal_code: text(body.postal_code, 20), country: text(body.country, 2).toUpperCase(),
  };
  if (!address.line1 || !address.city || !/^[A-Z]{2}$/.test(address.country)) throw new HttpError(400, "Add the street, city and country of your business.");
  const current = await getStripe().tax.settings.retrieve({}, stripeOptions(context));
  try {
    await getStripe().tax.settings.update({
      head_office: { address: Object.fromEntries(Object.entries(address).filter(([, v]) => v)) },
      ...(current.defaults?.tax_behavior ? {} : { defaults: { tax_behavior: "exclusive" as const } }),
    }, stripeOptions(context));
  } catch (error) {
    throw new HttpError(400, stripeMessage(error, "Stripe didn't accept that address. Check it and try again."));
  }
}

function stripeMessage(error: unknown, fallback: string) {
  const message = (error as { raw?: { message?: string }; message?: string })?.raw?.message;
  return typeof message === "string" && message.length < 300 ? message : fallback;
}

/** Stripe's options for one kind of registration. */
export function registrationParams(kind: unknown, place: unknown): Stripe.Tax.RegistrationCreateParams {
  const found = REGISTRATION_KINDS.find((k) => k.kind === kind);
  if (!found) throw new HttpError(400, "Choose the kind of registration.");
  const code = typeof place === "string" ? place.toUpperCase() : "";
  const base = { active_from: "now" as const };
  const k = found.kind as RegistrationKind;
  if (k === "us_state") {
    if (!US_STATES[code]) throw new HttpError(400, "Choose the state.");
    return { ...base, country: "US", country_options: { us: { state: code, type: "state_sales_tax" } } };
  }
  if (k === "eu_oss_union" || k === "eu_oss_non_union" || k === "eu_standard") {
    if (!EU_COUNTRIES[code]) throw new HttpError(400, "Choose the EU country.");
    const type = k === "eu_oss_union" ? "oss_union" : k === "eu_oss_non_union" ? "oss_non_union" : "standard";
    const options = { type, ...(type === "standard" ? { standard: { place_of_supply_scheme: "standard" } } : {}) };
    return { ...base, country: code, country_options: { [code.toLowerCase()]: options } as Stripe.Tax.RegistrationCreateParams.CountryOptions };
  }
  const simple: Record<string, [string, string]> = { gb: ["GB", "standard"], ca_gst: ["CA", "standard"], ca_simplified: ["CA", "simplified"], au: ["AU", "standard"], nz: ["NZ", "standard"], no: ["NO", "standard"], ch: ["CH", "standard"] };
  const [country, type] = simple[k];
  return { ...base, country, country_options: { [country.toLowerCase()]: { type } } as Stripe.Tax.RegistrationCreateParams.CountryOptions };
}

/** Adds a registration; the first one also switches tax collection on, since collecting is why it's added. */
export async function addRegistration(storeId: string, body: Record<string, unknown>) {
  const context = await requireContext(storeId);
  const params = registrationParams(body.kind, body.place);
  const existing = (await listAll(context)).map(shape).filter((r) => r.status !== "expired");
  const { label } = describe(params.country, params.country_options);
  if (existing.some((r) => r.label === label)) throw new HttpError(409, `${label} is already on your list.`);
  try {
    await getStripe().tax.registrations.create(params, stripeOptions(context));
  } catch (error) {
    throw new HttpError(400, stripeMessage(error, "Stripe didn't accept that registration."));
  }
  if (!existing.length) {
    const { error } = await getSupabase().from("stores").update({ collect_tax: true }).eq("id", storeId);
    if (error) throw new Error("Could not switch tax collection on");
  }
}

/** Ends a registration now; Stripe keeps it for the record and stops charging tax there. */
export async function endRegistration(storeId: string, id: unknown) {
  const context = await requireContext(storeId);
  if (typeof id !== "string" || !/^taxreg_[A-Za-z0-9]+$/.test(id)) throw new HttpError(400, "Choose a registration.");
  const mine = (await listAll(context)).some((r) => r.id === id);
  if (!mine) throw new HttpError(404, "That registration isn't on your Stripe account.");
  await getStripe().tax.registrations.update(id, { expires_at: "now" }, stripeOptions(context));
}
