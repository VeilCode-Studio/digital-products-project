/**
 * Sales tax, the parts the browser and server share. The merchant is the seller: PodStore works the tax
 * out and adds it at checkout only where they tell us they're registered, and they file it themselves.
 */

export const EU_COUNTRIES: Record<string, string> = {
  AT: "Austria", BE: "Belgium", BG: "Bulgaria", HR: "Croatia", CY: "Cyprus", CZ: "Czechia", DK: "Denmark", EE: "Estonia",
  FI: "Finland", FR: "France", DE: "Germany", GR: "Greece", HU: "Hungary", IE: "Ireland", IT: "Italy", LV: "Latvia",
  LT: "Lithuania", LU: "Luxembourg", MT: "Malta", NL: "Netherlands", PL: "Poland", PT: "Portugal", RO: "Romania",
  SK: "Slovakia", SI: "Slovenia", ES: "Spain", SE: "Sweden",
};

export const US_STATES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut",
  DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana",
  NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
  NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania",
  RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

/** Places with no statewide sales tax: nothing to register for at state level. */
export const NO_STATE_SALES_TAX = new Set(["AK", "DE", "MT", "NH", "OR"]);

/**
 * Yearly sales (USD) at which a seller outside a US state usually has to register there ("economic nexus").
 * Most states use $100,000; these are the exceptions. Some states also count orders, and the window
 * (calendar or rolling year) differs, so this is an early warning, not advice: Stripe's own monitoring
 * and the state's site have the final say. Reviewed December 2026.
 */
export const US_THRESHOLD_EXCEPTIONS: Record<string, number> = { AL: 250_000, MS: 250_000, CA: 500_000, TX: 500_000, NY: 500_000 };
export const US_DEFAULT_THRESHOLD = 100_000;
export const THRESHOLDS_REVIEWED = "December 2026";
export function usThreshold(state: string): number | null {
  if (NO_STATE_SALES_TAX.has(state)) return null;
  return US_THRESHOLD_EXCEPTIONS[state] ?? US_DEFAULT_THRESHOLD;
}

/** The kinds of registration a merchant can add here: the common ones for print-on-demand, digital and dropshipping sellers. */
export type RegistrationKind = "us_state" | "gb" | "eu_oss_union" | "eu_oss_non_union" | "eu_standard" | "ca_gst" | "ca_simplified" | "au" | "nz" | "no" | "ch";

export const REGISTRATION_KINDS: { kind: RegistrationKind; label: string; hint: string; pick?: "us_state" | "eu_country" }[] = [
  { kind: "us_state", label: "US state sales tax", hint: "One state you hold a sales tax permit in.", pick: "us_state" },
  { kind: "gb", label: "UK VAT", hint: "You have a UK VAT number." },
  { kind: "eu_oss_union", label: "EU VAT One Stop Shop (EU business)", hint: "Your business is in the EU and files OSS for sales to other EU countries. Pick the country you file in.", pick: "eu_country" },
  { kind: "eu_oss_non_union", label: "EU VAT One Stop Shop (non-EU business)", hint: "Your business is outside the EU and files non-Union OSS for digital sales to EU shoppers. Pick the country you registered with.", pick: "eu_country" },
  { kind: "eu_standard", label: "VAT in one EU country", hint: "A local VAT number in one EU country.", pick: "eu_country" },
  { kind: "ca_gst", label: "Canada GST/HST", hint: "You have a GST/HST number." },
  { kind: "ca_simplified", label: "Canada GST/HST (simplified)", hint: "Non-resident sellers of digital products registered under the simplified regime." },
  { kind: "au", label: "Australia GST", hint: "You have an ABN registered for GST." },
  { kind: "nz", label: "New Zealand GST", hint: "You have a GST number." },
  { kind: "no", label: "Norway VAT", hint: "You are registered for Norwegian VAT (VOEC or standard)." },
  { kind: "ch", label: "Switzerland VAT", hint: "You have a Swiss VAT number." },
];

/** A registration as the admin shows it, whatever Stripe calls it. */
export type TaxRegistration = { id: string; country: string; region: string | null; label: string; status: "active" | "scheduled" | "expired"; since: number; until: number | null };

export function placeName(country: string, region?: string | null): string {
  if (country === "US" && region) return US_STATES[region] ?? region;
  if (country === "US") return "United States";
  if (country === "GB") return "United Kingdom";
  return EU_COUNTRIES[country] ?? ({ CA: "Canada", AU: "Australia", NZ: "New Zealand", NO: "Norway", CH: "Switzerland" } as Record<string, string>)[country] ?? country;
}

/** One place's sales over the last 12 months, against its registration threshold where we know one. */
export type LocationSales = {
  country: string;
  region: string | null;
  name: string;
  orders: number;
  /** Sales in USD cents (orders in other currencies are counted separately in `otherCurrency`). */
  sales: number;
  tax: number;
  threshold: number | null;
  registered: boolean;
  state: "registered" | "over" | "near" | "watch" | "none";
};

/** How close a place is: over at 100%, near from 80%. */
export function thresholdState(sales: number, threshold: number | null, registered: boolean): LocationSales["state"] {
  if (registered) return "registered";
  if (threshold === null) return "none";
  const ratio = sales / (threshold * 100);
  return ratio >= 1 ? "over" : ratio >= 0.8 ? "near" : "watch";
}
