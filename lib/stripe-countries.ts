// Stripe Country Specs, verified 2026-11-29. Stripe validates this platform's
// eligibility for the selected country when creating the merchant account.
/**
 * The business country to preselect, from the visitor's location (Vercel's x-vercel-ip-country), so
 * connecting Stripe is one click. Nothing where Stripe isn't offered, and the person can always change
 * it before setup starts.
 */
export function suggestedStripeCountry(code: string | null | undefined) {
  const upper = (code ?? "").trim().toUpperCase();
  return STRIPE_COUNTRIES.find((country) => country === upper);
}

export const STRIPE_COUNTRIES = ["AE","AT","AU","BE","BG","BR","CA","CH","CY","CZ","DE","DK","EE","ES","FI","FR","GB","GI","GR","HK","HR","HU","IE","IN","IT","JP","LI","LT","LU","LV","MT","MX","MY","NL","NO","NZ","PL","PT","RO","SE","SG","SI","SK","TH","US"] as const;
