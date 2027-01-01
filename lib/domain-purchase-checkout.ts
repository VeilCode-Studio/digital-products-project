import { requireFeature } from "./platform-features";
import "server-only";
import { createHash } from "node:crypto";
import { getStripe } from "./stripe";
import { HttpError } from "./http";
import { domainServiceState, searchDomain } from "./domain-provider";
import { registrationContactSchema } from "./domain-registration-contact";
import {
  ownedDomainPurchase,
  saveReviewedDomainPurchase,
  bindDomainCheckout,
  DOMAIN_PURCHASE_APP,
  type DomainPurchaseContext,
} from "./domain-purchase-journal";
import { getSupabase } from "./supabase";
import { assertDomainName } from "./domains";
import { requireDomainSales } from "./domain-sales";
import { sellingPrice } from "./domain-price";
import { targetColumns, type DomainPurchase } from "./domain-purchase.types";

export async function startDomainPurchase(
  input: Record<string, unknown>,
  context: DomainPurchaseContext,
) {
  await requireFeature("domain_shopping");
  // Nobody is sent to pay, or back to an open checkout, for a domain we couldn't buy.
  await requireDomainSales();

  if (input.acceptTerms !== true)
    throw new HttpError(
      400,
      "Accept the registration and payment terms before continuing.",
    );
  const parsed = registrationContactSchema.safeParse(input.contact);
  if (!parsed.success)
    throw new HttpError(
      400,
      "Complete the registrant contact details. Use a phone number with its country code, such as +14155550123.",
    );
  if (
    typeof input.productId !== "string" ||
    typeof input.requestId !== "string"
  )
    throw new HttpError(400, "Choose a store or product and start a new domain review.");
  const existing = await ownedDomainPurchase(input.requestId, context);
  const simulationScenario = context.livemode
    ? null
    : input.simulationScenario === "failure" ||
        input.simulationScenario === "uncertain"
      ? input.simulationScenario
      : "success";
  if (existing?.stripe_session_id) {
    if (
      input.expectedPrice !== existing.amount / 100 ||
      input.expectedRenewalPrice !== existing.renewal_amount / 100 ||
      input.expectedYears !== existing.years
    )
      throw new HttpError(
        409,
        "This purchase request changed. Start a new review.",
      );
    await saveReviewedDomainPurchase(
      {
        id: input.requestId,
        productId: input.productId,
        hostname: assertDomainName(input.hostname),
        amount: existing.amount,
        registrarAmount: existing.registrar_amount ?? undefined,
        renewalAmount: existing.renewal_amount,
        years: existing.years,
        autoRenew: existing.auto_renew,
        contact: parsed.data,
        simulationScenario,
      },
      context,
    );
    const session = await getStripe()
      .checkout.sessions.retrieve(
        existing.stripe_session_id,
        {},
        { timeout: 12000, maxNetworkRetries: 0 },
      )
      .catch(() => {
        throw new HttpError(
          503,
          "Checkout could not be confirmed. Check this purchase before trying again.",
        );
      });
    return {
      url: session.status === "open" ? session.url : null,
      purchaseId: existing.id,
    };
  }
  if (existing && Date.now() - Date.parse(existing.created_at) > 23 * 3600000)
    throw new HttpError(
      409,
      "This checkout needs reconciliation before another payment can be started.",
    );
  // A replay is still validated against its original terms/contact by saveReviewedDomainPurchase.
  const hostname = assertDomainName(input.hostname);
  const [quotes, schemaResponse, service] = await Promise.all([
    searchDomain(hostname),
    fetch(
      `https://api.vercel.com/v1/registrar/domains/${encodeURIComponent(hostname)}/contact-info/schema`,
      { cache: "no-store", signal: AbortSignal.timeout(12000) },
    ).catch(() => null),
    context.livemode
      ? domainServiceState()
      : Promise.resolve({ ready: true, message: "" }),
  ]);
  const [quote] = quotes;
  if (!quote?.available || !quote.price || !quote.renewalPrice || !quote.years)
    throw new HttpError(
      409,
      "This domain cannot be purchased right now. Search again.",
    );
  const price = sellingPrice(quote.price), renewalPrice = sellingPrice(quote.renewalPrice);
  if (
    price !== input.expectedPrice ||
    renewalPrice !== input.expectedRenewalPrice ||
    quote.years !== input.expectedYears
  )
    throw new HttpError(
      409,
      "The registration or renewal quote changed. Search again to review the latest price.",
    );
  if (quote.domain.split(".").some((part) => part.startsWith("xn--")))
    throw new HttpError(
      400,
      "Internationalized domain registration needs language details that are not supported yet.",
    );
  if (!schemaResponse?.ok)
    throw new HttpError(
      503,
      "The registrar's contact requirements could not be checked. Please try again.",
    );
  const schema = await schemaResponse.json().catch(() => null);
  if (!schema || typeof schema !== "object" || Array.isArray(schema))
    throw new HttpError(
      503,
      "The registrar returned invalid contact requirements.",
    );
  // Fail before payment for extensions requiring additional forms rather than buying with incomplete contacts.
  if (Object.keys(schema).length)
    throw new HttpError(
      400,
      "This domain extension requires additional registration details that are not supported yet. Choose another extension.",
    );
  if (!service.ready) throw new HttpError(503, service.message);
  const target = targetColumns(input.productId);
  const { data: connected, error: connectionError } = await getSupabase()
    .from("store_domains")
    .select("id")
    .eq("store_id", context.storeId)
    .eq(target.storefront_id ? "storefront_id" : "product_id", target.storefront_id ?? input.productId)
    .eq("role", "primary")
    .maybeSingle();
  if (connectionError)
    throw new HttpError(503, "Domain connections could not be checked.");
  if (connected)
    throw new HttpError(
      409,
      "This store already has a domain. Choose another store, or remove its current connection first.",
    );
  const purchase = await saveReviewedDomainPurchase(
    {
      id: input.requestId,
      productId: input.productId,
      hostname: quote.domain,
      amount: Math.round(price * 100),
      registrarAmount: Math.round(quote.price * 100),
      renewalAmount: Math.round(renewalPrice * 100),
      years: quote.years,
      // Not offered until merchants can be charged for renewals: Vercel would bill us for every one.
      autoRenew: existing?.auto_renew ?? false,
      contact: parsed.data,
      simulationScenario,
    },
    context,
  );
  return openDomainCheckout(purchase, parsed.data.email);
}

/** Stripe's page for a reviewed purchase or renewal. The card is held, not charged. */
export async function openDomainCheckout(purchase: DomainPurchase, email: string | undefined) {
  const live = purchase.livemode, renewal = purchase.kind === "renewal";
  const what = renewal ? "renewal" : "registration", done = renewal ? "renewed" : "registered";
  const metadata = {
    app: DOMAIN_PURCHASE_APP,
    purchase_id: purchase.id,
    domain: purchase.hostname,
    store_id: purchase.store_id,
    owner_id: purchase.owner_user_id,
    origin: purchase.origin,
  };
  const suffix = createHash("sha256")
    .update(purchase.id)
    .digest("hex")
    .slice(0, 8)
    .replace(/[0-9a-f]/g, (d) => String.fromCharCode(97 + parseInt(d, 16)));
  const session = await getStripe()
    .checkout.sessions.create(
      {
        mode: "payment",
        ui_mode: "hosted_page",
        adaptive_pricing: { enabled: false },
        client_reference_id: purchase.id,
        metadata,
        // Held now, charged once the domain is registered (lib/domain-purchase-fulfillment.ts). Cards only: other methods
        // can't be held, or take a first instalment straight away.
        payment_intent_data: { metadata, capture_method: "manual" },
        allowed_payment_method_types: ["card"],
        customer_email: email,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "usd",
              unit_amount: purchase.amount,
              product_data: {
                name: `${purchase.hostname}: ${live ? "" : "sandbox "}domain ${what}`,
                description: `${purchase.years} year ${what}${live ? "" : `. Test payment and simulated ${what}; no real domain is bought`}.`,
              },
            },
          },
        ],
        success_url: `${purchase.origin}/admin/domains?purchase=${purchase.id}`,
        cancel_url: `${purchase.origin}/admin/domains?purchase=${purchase.id}`,
        integration_identifier: `domain-purchase-${suffix}`,
        custom_text: {
          submit: {
            message: live
              ? `Your card is held now and charged only once the domain is ${done}. If that fails, you aren't charged. ${renewal ? "Renewals" : "Registered domains"} are non-refundable.`
              : "Sandbox only: no real money moves and no real domain is registered.",
          },
        },
      },
      {
        idempotencyKey: `domain-purchase-${purchase.id}`,
        maxNetworkRetries: 0,
        timeout: 15000,
      },
    )
    .catch(() => {
      throw new HttpError(
        503,
        "Checkout could not be confirmed. Retry this same review to recover it; do not start another purchase.",
      );
    });
  await bindDomainCheckout(purchase, session);
  if (!session.url)
    throw new HttpError(
      503,
      "Checkout is not available. Check this purchase before trying again.",
    );
  return { url: session.url, purchaseId: purchase.id };
}
