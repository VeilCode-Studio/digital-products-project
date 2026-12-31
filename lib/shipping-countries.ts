// The countries PodStore can deliver to, and a workspace's choices among them (stores.shipping_settings).
// The United States is always on. Safe to import from the browser.

export const SHIP_COUNTRIES = ["US", "CA", "GB", "AU"] as const;
export type ShipCountry = (typeof SHIP_COUNTRIES)[number];
export type AbroadCountry = Exclude<ShipCountry, "US">;
export const ABROAD_COUNTRIES: AbroadCountry[] = ["CA", "GB", "AU"];

export const COUNTRY_NAMES: Record<ShipCountry, string> = {
  US: "United States", CA: "Canada", GB: "United Kingdom", AU: "Australia",
};
/** How a country reads mid-sentence: "to the United States". */
export const inCountry = (code: ShipCountry) => (code === "US" || code === "GB" ? `the ${COUNTRY_NAMES[code]}` : COUNTRY_NAMES[code]);

/** Suppliers need a state to quote these; their rates are the same across the mainland, so one stands for all. */
export const QUOTE_STATE: Partial<Record<ShipCountry, string>> = { US: "NY", CA: "ON", AU: "NSW" };

export type ShippingSettings = {
  /** Price US delivery from the supplier instead of the store's own rates. */
  usLive: boolean;
  /** One product's own rule (settingsFor): the store pays US delivery. Never set for a whole account. */
  usFree?: boolean;
  /** Countries switched on besides the US; `free` means the store pays the supplier's delivery charge. */
  countries: Partial<Record<AbroadCountry, { free: boolean }>>;
};

/** Who pays US delivery for one product: the buyer at the supplier's price, the store, or the store's own rates. */
export const US_RULES = ["supplier", "free", "rates"] as const;
export type UsRule = (typeof US_RULES)[number];
export const isUsRule = (value: unknown): value is UsRule => US_RULES.includes(value as UsRule);

/** The settings one product sells under. Without a rule of its own (products.us_shipping) they're the account's. */
export function settingsFor(settings: ShippingSettings, rule: UsRule | null | undefined): ShippingSettings {
  return rule ? { ...settings, usLive: rule === "supplier", usFree: rule === "free" } : settings;
}

/** The US options a product offers: with free delivery, its cheapest one at no charge. */
export function ruleRates<T extends { name: string; amount: number }>(rates: T[], rule: UsRule | null | undefined): T[] {
  if (rule !== "free" || !rates.length) return rates;
  const cheapest = rates.reduce((low, rate) => (rate.amount < low.amount ? rate : low));
  return [{ ...cheapest, amount: 0, name: cheapest.amount ? "Free shipping" : cheapest.name }];
}

/** The US prices a product offers now: null when its supplier's live price decides, which needs a product a supplier ships. */
export function usPrices(rates: { name: string; amount: number }[], rule: UsRule, supplied: boolean): number[] | null {
  if (rule === "free") return [0];
  return rule === "supplier" && supplied ? null : ruleRates(rates, rule).map((rate) => rate.amount);
}

export const isShipCountry = (value: unknown): value is ShipCountry => SHIP_COUNTRIES.includes(value as ShipCountry);

/** Reads saved settings; anything missing or malformed means the United States only. */
export function parseShippingSettings(value: unknown): ShippingSettings {
  const raw = (value && typeof value === "object" ? value : {}) as { usLive?: unknown; countries?: unknown };
  const saved = (raw.countries && typeof raw.countries === "object" ? raw.countries : {}) as Record<string, unknown>;
  const countries: ShippingSettings["countries"] = {};
  for (const code of ABROAD_COUNTRIES) {
    const entry = saved[code];
    if (entry && typeof entry === "object") countries[code] = { free: (entry as { free?: unknown }).free === true };
  }
  return { usLive: raw.usLive === true, countries };
}

export const shipsTo = (settings: ShippingSettings): ShipCountry[] => SHIP_COUNTRIES.filter((code) => code === "US" || !!settings.countries[code]);

/** "the United States, Canada and Australia". */
export function countryList(codes: ShipCountry[]) {
  const names = codes.map(inCountry);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] ?? "";
}

/** What the storefront needs to know: the countries to offer, and whether delivery has to be priced by a quote. */
export type DeliveryOptions = {
  countries: ShipCountry[]; quoted: boolean; quotedUs?: boolean; abroad?: { code: AbroadCountry; free: boolean }[];
  /** On a product's own page: its supplier prices US delivery live, so typed US prices and days give way to the quote. */
  liveUs?: boolean;
  /** On a product's own page: what US delivery costs now (lib/shipping-copy.ts), so a typed price that differs isn't shown. */
  us?: import("./shipping-copy").UsDelivery;
};
export const US_ONLY: DeliveryOptions = { countries: ["US"], quoted: false };
export function deliveryOptions(value: unknown, rule?: UsRule | null): DeliveryOptions {
  const settings = settingsFor(parseShippingSettings(value), rule);
  const countries = shipsTo(settings);
  return {
    countries, quoted: countries.length > 1 || settings.usLive, quotedUs: settings.usLive,
    abroad: ABROAD_COUNTRIES.flatMap((code) => (settings.countries[code] ? [{ code, free: settings.countries[code]!.free }] : [])),
  };
}
