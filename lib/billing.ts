import "server-only";
import type Stripe from "stripe";
import { getStripe } from "./stripe";
import { getSupabase } from "./supabase";
import { getEnv } from "./env";
import { HttpError } from "./http";
import { billingConfig, billingMode, workspaceBilling } from "./billing-access";
import {
  BILLING_APP,
  PLANS,
  hasSellingAccess,
  type PaidPlan,
  type BillingInterval,
  type WorkspaceBilling,
} from "./billing-plans";
import { merchantSetup } from "./merchant-setup";
import { platformFeatures } from "./platform-features";
const iso = (seconds: number | null | undefined) =>
  seconds ? new Date(seconds * 1000).toISOString() : null;
const objectId = (value: string | { id: string } | null | undefined) =>
  typeof value === "string" ? value : (value?.id ?? null);
function stripeUrl(raw: string | null) {
  const u = new URL(raw ?? "");
  if (u.protocol !== "https:" || !u.hostname.endsWith(".stripe.com"))
    throw new HttpError(503, "Stripe returned an invalid billing link.");
  return u.toString();
}
/** Partner price: Grow, monthly, for the owner emails in PARTNER_PLAN_EMAILS, via the Stripe coupon PARTNER_PLAN_COUPON. */
const PARTNER_DISCOUNT = PLANS.grow.month - 50;
async function partnerCoupon(ownerId: string) {
  const coupon = process.env.PARTNER_PLAN_COUPON?.trim();
  const allowed = (process.env.PARTNER_PLAN_EMAILS ?? "").split(",").map((v) => v.trim().toLowerCase()).filter(Boolean);
  if (!coupon || !allowed.length) return null;
  const { data } = await getSupabase().auth.admin.getUserById(ownerId);
  const email = data.user?.email?.toLowerCase();
  return email && data.user?.email_confirmed_at && allowed.includes(email) ? coupon : null;
}
export async function billingData(storeId: string) {
  const owner = await getSupabase().from("stores").select("owner_user_id").eq("id", storeId).maybeSingle();
  const partnerOffer = !!owner.data?.owner_user_id && !!(await partnerCoupon(owner.data.owner_user_id));
  const [config, row, features, attempt, usage] = await Promise.all([
    billingConfig(),
    workspaceBilling(storeId),
    platformFeatures(),
    getSupabase()
      .from("billing_checkouts")
      .select("*")
      .eq("store_id", storeId)
      .eq("livemode", billingMode())
      .maybeSingle(),
    getSupabase().rpc("workspace_billing_usage", { p_store_id: storeId }),
  ]);
  if (attempt.error)
    throw new HttpError(503, "Subscription checkout could not be loaded.");
  const access = await (
    await import("./workspace-access")
  ).workspaceAccess(storeId);
  return {
    enabled: config.enabled,
    plan: row?.plan ?? "build",
    status: row?.status ?? "none",
    selling: hasSellingAccess(row),
    trialUsed:
      !!row?.trial_used ||
      !access.trialEnd ||
      Date.parse(access.trialEnd) <= Date.now(),
    trialEnd: row?.trial_end ?? access.trialEnd,
    paidThrough: row?.paid_through ?? null,
    cancelAtPeriodEnd: row?.cancel_at_period_end ?? false,
    riskHold: row?.risk_hold ?? false,
    canManage: !!row?.subscription_id,
    canSubscribe:
      !row?.subscription_id ||
      ["canceled", "incomplete_expired"].includes(row.status),
    growAvailable: features.flags.storefronts,
    pendingCheckout:
      !!attempt.data && ["pending", "open"].includes(attempt.data.state),
    foundingOffer: !!config.founder_coupon,
    partnerOffer,
    usage: usage.error ? null : usage.data,
  };
}
export async function startSubscription(
  storeId: string,
  ownerId: string,
  plan: unknown,
  interval: unknown,
  offer?: unknown,
) {
  const partnerCouponId = offer === "partner" ? await partnerCoupon(ownerId) : null;
  if (offer === "partner" && (!partnerCouponId || plan !== "grow" || interval !== "month"))
    throw new HttpError(403, "This offer is not available for your account.");
  if (
    !["launch", "grow"].includes(String(plan)) ||
    !["month", "year"].includes(String(interval))
  )
    throw new HttpError(400, "Choose a valid plan and billing interval.");
  if (plan === "grow" && !(await platformFeatures()).flags.storefronts)
    throw new HttpError(
      409,
      "Grow is not available while storefronts are paused.",
    );
  const config = await billingConfig();
  if (!config.enabled)
    throw new HttpError(
      503,
      "Subscriptions are not available yet. You can keep building drafts.",
    );
  const setup = await merchantSetup(storeId, undefined, true);
  const access = await (
    await import("./workspace-access")
  ).workspaceAccess(storeId);
  if (setup.store.owner_user_id !== ownerId)
    throw new HttpError(403, "Workspace access denied.");
  if (
    access.allowed &&
    !setup.steps
      .filter((s) =>
        ["profile", "product", "shipping", "payments"].includes(s.id),
      )
      .every((s) => s.done)
  )
    throw new HttpError(
      409,
      "Finish your profile, first product and Stripe payment setup before starting your selling trial.",
    );
  const { data, error } = await getSupabase().rpc("reserve_billing_checkout", {
    p_store_id: storeId,
    p_owner_id: ownerId,
    p_livemode: billingMode(),
    p_plan: String(plan),
    p_interval: String(interval),
  });
  const attempt = data?.[0];
  if (error || !attempt)
    throw new HttpError(
      error?.code === "PT409" ? 409 : 503,
      error?.code === "PT409"
        ? error.message
        : "Subscription checkout could not be reserved.",
    );
  const stripe = getStripe();
  let row = await workspaceBilling(storeId);
  if (!row) throw new HttpError(503, "Billing could not be prepared.");
  if (!row.customer_id) {
    if (Date.now() - Date.parse(row.created_at) > 23 * 3600000)
      throw new HttpError(
        409,
        "Your unfinished billing setup needs a support review.",
      );
    const customer = await stripe.customers.create(
      { metadata: { app: BILLING_APP, store_id: storeId } },
      { idempotencyKey: `workspace-customer-${storeId}-${billingMode()}` },
    );
    const saved = await getSupabase()
      .from("workspace_billing")
      .update({ customer_id: customer.id })
      .eq("store_id", storeId)
      .eq("livemode", billingMode())
      .is("customer_id", null)
      .select("*")
      .maybeSingle();
    row = saved.data ?? (await workspaceBilling(storeId));
    if (saved.error || row?.customer_id !== customer.id)
      throw new HttpError(
        503,
        "Billing customer could not be saved. Please retry.",
      );
  }
  if (attempt.stripe_session_id) {
    const session = await stripe.checkout.sessions.retrieve(
      attempt.stripe_session_id,
    );
    if (session.status === "open") return stripeUrl(session.url);
    throw new HttpError(
      409,
      "Refresh Billing to check or clear your previous subscription checkout.",
    );
  }
  const price = await stripe.prices.retrieve(attempt.price_id),
    expected = PLANS[attempt.plan][attempt.interval];
  if (
    !price.active ||
    price.livemode !== billingMode() ||
    price.currency !== "usd" ||
    price.unit_amount !== expected ||
    price.recurring?.interval !== attempt.interval ||
    price.recurring.interval_count !== 1
  )
    throw new HttpError(
      503,
      "The subscription price is not configured correctly.",
    );
  if (partnerCouponId) {
    const coupon = await stripe.coupons.retrieve(partnerCouponId);
    if (!coupon.valid || coupon.livemode !== billingMode() || coupon.currency !== "usd" || coupon.amount_off !== PARTNER_DISCOUNT || coupon.duration !== "forever")
      throw new HttpError(503, "The partner price is not configured correctly.");
  }
  const metadata = {
    app: BILLING_APP,
    store_id: storeId,
    attempt_id: attempt.id,
  };
  const session = await stripe.checkout.sessions.create(
    {
      mode: "subscription",
      customer: row!.customer_id!,
      line_items: [{ price: price.id, quantity: 1 }],
      client_reference_id: storeId,
      metadata,
      subscription_data: {
        metadata,
        ...(attempt.trial_days &&
        access.trialEnd &&
        Date.parse(access.trialEnd) > Date.parse(attempt.created_at)
          ? Date.parse(access.trialEnd) - Date.parse(attempt.created_at) >
            48 * 3600000
            ? { trial_end: Math.floor(Date.parse(access.trialEnd) / 1000) }
            : {
                trial_period_days: Math.max(
                  1,
                  Math.ceil(
                    (Date.parse(access.trialEnd) -
                      Date.parse(attempt.created_at)) /
                      86400000,
                  ),
                ),
              }
          : {}),
      },
      ...(partnerCouponId || attempt.coupon_id
        ? { discounts: [{ coupon: (partnerCouponId ?? attempt.coupon_id)! }] }
        : {}),
      billing_address_collection: "required",
      custom_text: {
        submit: {
          message: `Subscriptions renew automatically until cancelled. Review the [PodStore subscription terms](${getEnv().APP_URL}/subscription-terms).`,
        },
      },
      ...(config.automatic_tax
        ? {
            automatic_tax: { enabled: true },
            customer_update: { address: "auto" as const },
          }
        : {}),
      integration_identifier: "veilcode_workspace_abcdwxyz",
      success_url: `${getEnv().APP_URL}/admin/billing?checkout=success`,
      cancel_url: `${getEnv().APP_URL}/admin/billing?checkout=cancelled`,
      expires_at: Math.floor(Date.parse(attempt.created_at) / 1000) + 86400,
    },
    { idempotencyKey: `workspace-subscription-${attempt.id}` },
  );
  if (
    session.livemode !== billingMode() ||
    objectId(session.customer) !== row!.customer_id
  )
    throw new HttpError(
      503,
      "Stripe returned an incompatible subscription checkout.",
    );
  const saved = await getSupabase()
    .from("billing_checkouts")
    .update({ stripe_session_id: session.id, state: "open" })
    .eq("id", attempt.id)
    .eq("store_id", storeId)
    .is("stripe_session_id", null)
    .select("stripe_session_id")
    .maybeSingle();
  if (saved.error || !saved.data) {
    const current = await getSupabase()
      .from("billing_checkouts")
      .select("stripe_session_id")
      .eq("id", attempt.id)
      .single();
    if (current.error || current.data?.stripe_session_id !== session.id)
      throw new HttpError(
        503,
        "Checkout could not be saved. Retry to reuse it.",
      );
  }
  return stripeUrl(session.url);
}
export async function cancelBillingCheckout(storeId: string) {
  const { data: a, error } = await getSupabase()
    .from("billing_checkouts")
    .select("*")
    .eq("store_id", storeId)
    .eq("livemode", billingMode())
    .maybeSingle();
  if (error) throw new HttpError(503, "Checkout could not be loaded.");
  if (!a || !["pending", "open"].includes(a.state)) return;
  // Never discard an unknown Stripe request; retries must keep the same idempotency key.
  if (!a.stripe_session_id)
    throw new HttpError(
      409,
      "Retry the pending checkout before cancelling it.",
    );
  const s = await getStripe().checkout.sessions.retrieve(a.stripe_session_id);
  if (s.status === "complete")
    throw new HttpError(
      409,
      "This checkout completed. Refresh Billing and manage the subscription.",
    );
  if (s.status === "open") await getStripe().checkout.sessions.expire(s.id);
  const saved = await getSupabase()
    .from("billing_checkouts")
    .update({ state: "expired" })
    .eq("id", a.id);
  if (saved.error)
    throw new HttpError(503, "Checkout cancellation could not be saved.");
  await getSupabase()
    .from("billing_founders")
    .update({ reserved_until: new Date().toISOString() })
    .eq("store_id", storeId)
    .eq("livemode", billingMode())
    .is("paid_at", null);
}
export async function billingPortal(storeId: string) {
  const [row, config] = await Promise.all([
    workspaceBilling(storeId),
    billingConfig(),
  ]);
  if (!row?.customer_id || !row.subscription_id || !config.portal_configuration)
    throw new HttpError(409, "There is no subscription to manage yet.");
  const configuration = (await platformFeatures()).flags.storefronts
    ? (config.grow_portal_configuration ?? config.portal_configuration)
    : config.portal_configuration;
  return stripeUrl(
    (
      await getStripe().billingPortal.sessions.create({
        customer: row.customer_id,
        configuration,
        return_url: `${getEnv().APP_URL}/admin/billing`,
      })
    ).url,
  );
}
export async function syncSubscription(row: WorkspaceBilling, id: string) {
  const observed = new Date().toISOString(),
    sub = await getStripe().subscriptions.retrieve(id, {
      expand: ["latest_invoice"],
    });
  if (
    sub.livemode !== billingMode() ||
    objectId(sub.customer) !== row.customer_id
  )
    throw new Error("Billing subscription ownership mismatch");
  const config = await billingConfig(),
    item = sub.items.data[0],
    entry = Object.entries(config.prices).find(
      ([, price]) => price === item?.price.id,
    );
  if (!entry || sub.items.data.length !== 1 || item.quantity !== 1)
    throw new Error("Unknown workspace subscription price");
  const [plan, interval] = entry[0].split("_") as [PaidPlan, BillingInterval];
  const invoice =
    typeof sub.latest_invoice === "object" ? sub.latest_invoice : null;
  const paid =
    invoice?.status === "paid" && sub.status === "active"
      ? iso(item.current_period_end)
      : null;
  const saved = await getSupabase().rpc("sync_workspace_billing", {
    p_store_id: row.store_id,
    p_livemode: billingMode(),
    p_subscription_id: id,
    p_plan: plan,
    p_status: sub.status,
    p_interval: interval,
    p_trial_end: iso(sub.trial_end),
    p_paid_through: paid,
    p_cancel: sub.cancel_at_period_end,
    p_observed_at: observed,
  });
  if (saved.error) throw new Error("Subscription snapshot could not be saved");
  if (["canceled", "incomplete_expired"].includes(sub.status)) {
    const r = await getSupabase()
      .from("billing_founders")
      .update({ reserved_until: new Date().toISOString() })
      .eq("store_id", row.store_id)
      .eq("livemode", billingMode())
      .is("paid_at", null);
    if (r.error) throw Error("Founding offer could not be released");
  } else if (paid && invoice && invoice.amount_paid > 0) {
    const r = await getSupabase()
      .from("billing_founders")
      .update({ paid_at: new Date().toISOString() })
      .eq("store_id", row.store_id)
      .eq("livemode", billingMode())
      .is("paid_at", null);
    if (r.error) throw Error("Founding offer could not be confirmed");
  }
  return sub;
}
export async function refreshBilling(storeId: string) {
  const row = await workspaceBilling(storeId);
  if (!row?.customer_id) return;
  const { data: a, error } = await getSupabase()
    .from("billing_checkouts")
    .select("*")
    .eq("store_id", storeId)
    .eq("livemode", billingMode())
    .maybeSingle();
  if (error) throw Error("Checkout could not be loaded");
  if (a?.stripe_session_id) {
    const s = await getStripe().checkout.sessions.retrieve(a.stripe_session_id);
    if (
      s.livemode !== billingMode() ||
      objectId(s.customer) !== row.customer_id ||
      s.mode !== "subscription" ||
      s.metadata?.app !== BILLING_APP ||
      s.metadata.attempt_id !== a.id ||
      s.client_reference_id !== storeId
    )
      throw Error("Subscription checkout mismatch");
    if (s.status === "complete" && objectId(s.subscription)) {
      await syncSubscription(row, objectId(s.subscription)!);
      const r = await getSupabase()
        .from("billing_checkouts")
        .update({ state: "complete" })
        .eq("id", a.id);
      if (r.error) throw Error("Checkout completion could not be recorded");
      return;
    } else if (s.status === "expired") {
      const r = await getSupabase()
        .from("billing_checkouts")
        .update({ state: "expired" })
        .eq("id", a.id);
      if (r.error) throw Error("Checkout expiry could not be recorded");
      const released = await getSupabase()
        .from("billing_founders")
        .update({ reserved_until: new Date().toISOString() })
        .eq("store_id", storeId)
        .eq("livemode", billingMode())
        .is("paid_at", null);
      if (released.error)
        throw Error("Founding reservation could not be released");
    }
  }
  if (row.subscription_id) await syncSubscription(row, row.subscription_id);
}
export const BILLING_EVENTS = [
  "checkout.session.completed",
  "checkout.session.expired",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "customer.subscription.trial_will_end",
  "invoice.paid",
  "invoice.payment_failed",
  "invoice.payment_action_required",
  "charge.refunded",
  "charge.dispute.created",
  "radar.early_fraud_warning.created",
] as const;
export async function handleBillingEvent(
  event: Stripe.Event,
): Promise<boolean> {
  if (event.account || event.livemode !== billingMode()) return false;
  const object = event.data.object;
  if (event.type.startsWith("checkout.session.")) {
    const session = object as Stripe.Checkout.Session;
    if (session.metadata?.app !== BILLING_APP) return false;
    const storeId = session.client_reference_id;
    if (!storeId) throw Error("Billing checkout has no workspace");
    await refreshBilling(storeId);
    return true;
  }
  if (!BILLING_EVENTS.includes(event.type as (typeof BILLING_EVENTS)[number]))
    return false;
  let customer: string | null = null,
    subscription: string | null = null,
    hold = false;
  if (object.object === "subscription") {
    customer = objectId(object.customer);
    subscription = object.id;
  } else if (object.object === "invoice") {
    customer = objectId(object.customer);
    subscription = objectId(object.parent?.subscription_details?.subscription);
  } else if (object.object === "charge") {
    customer = objectId(object.customer);
    hold = object.refunded;
  } else if (
    object.object === "dispute" ||
    object.object === "radar.early_fraud_warning"
  ) {
    const chargeId = objectId(object.charge);
    if (chargeId) {
      const charge = await getStripe().charges.retrieve(chargeId);
      customer = objectId(charge.customer);
      hold = true;
    }
  }
  if (!customer || !("id" in object)) return true;
  const { data: row, error } = await getSupabase()
    .from("workspace_billing")
    .select("*")
    .eq("customer_id", customer)
    .eq("livemode", billingMode())
    .maybeSingle();
  if (error) throw Error("Billing customer could not be resolved");
  if (!row) return true;
  const recorded = await getSupabase()
    .from("billing_events")
    .select("event_id")
    .eq("event_id", event.id)
    .eq("livemode", billingMode())
    .maybeSingle();
  if (recorded.error) throw Error("Billing event could not be checked");
  if (recorded.data) return true;
  if (hold) {
    const r = await getSupabase()
      .from("workspace_billing")
      .update({ risk_hold: true })
      .eq("store_id", row.store_id)
      .eq("livemode", billingMode());
    if (r.error) throw Error("Billing risk hold could not be saved");
  }
  if (subscription) {
    if (row.subscription_id === subscription)
      await syncSubscription(row, subscription);
    // A replacement subscription must come from this workspace's current,
    // completed Checkout Session. Old lifecycle events cannot rebind it.
    else await refreshBilling(row.store_id);
  }
  const saved = await getSupabase().from("billing_events").insert({
    event_id: event.id,
    livemode: billingMode(),
    store_id: row.store_id,
    kind: event.type,
    object_id: object.id,
  });
  if (saved.error && saved.error.code !== "23505")
    throw Error("Billing event could not be recorded");
  return true;
}
