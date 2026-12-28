import { beforeEach, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type Stripe from "stripe";
import {
  resetFakes,
  state,
  OWNER_ID,
  billingSubscriptionsRetrieve,
  billingCustomersCreate,
  billingPortalCreate,
  billingChargesRetrieve,
  sessionsCreate,
  sessionsRetrieve,
  pricesRetrieve,
  sendEmail,
} from "./fakes";
import { STORE_ID } from "../lib/store-config";
import {
  hasSellingAccess,
  BILLING_APP,
  type WorkspaceBilling,
} from "../lib/billing-plans";
import { requireSellingAccess, requireGrowAccess } from "../lib/billing-access";
import {
  startSubscription,
  handleBillingEvent,
  refreshBilling,
  billingPortal,
} from "../lib/billing";
import { PlanCards } from "../components/billing-panel";
const ready = vi.hoisted(() => ({ value: true }));
vi.mock("../lib/merchant-setup", async (original) => ({
  ...(await original<typeof import("../lib/merchant-setup")>()),
  merchantSetup: async () => ({
    store: { owner_user_id: OWNER_ID },
    lists: [{ steps: ["details", "product", "payments"].map((id) => ({ id, status: ready.value ? "done" : "open" })) }],
  }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));
const future = () => new Date(Date.now() + 86400000).toISOString();
function row(extra: Partial<WorkspaceBilling> = {}) {
  const r = {
    store_id: STORE_ID,
    livemode: false,
    customer_id: "cus_workspace",
    subscription_id: null,
    plan: "build",
    status: "none",
    interval: null,
    trial_used: false,
    trial_end: null,
    paid_through: null,
    risk_hold: false,
    last_observed_at: "",
    cancel_at_period_end: false,
    created_at: new Date().toISOString(),
    ...extra,
  } as WorkspaceBilling;
  state.workspace_billing.push(r);
  return r;
}
function sub(extra: Record<string, unknown> = {}) {
  return {
    id: "sub_workspace",
    object: "subscription",
    customer: "cus_workspace",
    livemode: false,
    status: "active",
    trial_end: null,
    cancel_at_period_end: false,
    items: {
      data: [
        {
          price: { id: "price_launch_month" },
          quantity: 1,
          current_period_end: Math.floor(Date.now() / 1000) + 86400,
        },
      ],
    },
    latest_invoice: { id: "in_workspace", status: "paid", amount_paid: 1900 },
    ...extra,
  };
}
function evt(type: string, object: object, id = "evt_billing") {
  return { id, type, livemode: false, data: { object } } as Stripe.Event;
}
beforeEach(() => {
  resetFakes();
  ready.value = true;
  const c = state.billing_config.find((c) => !c.livemode)!;
  Object.assign(c, {
    enabled: true,
    prices: {
      launch_month: "price_launch_month",
      launch_year: "price_launch_year",
      grow_month: "price_grow_month",
    },
    portal_configuration: "bpc_launch",
    grow_portal_configuration: "bpc_grow",
    founder_coupon: "coupon_founder",
  });
});
it("fails closed for Build, expired trials, failed invoices, cancellation and risk holds", async () => {
  expect(hasSellingAccess(null)).toBe(false);
  await expect(requireSellingAccess(STORE_ID)).rejects.toMatchObject({
    status: 402,
  });
  const r = row({ status: "trialing", trial_end: future() });
  await expect(requireSellingAccess(STORE_ID)).resolves.toBeUndefined();
  r.trial_end = new Date(Date.now() - 1).toISOString();
  expect(hasSellingAccess(r)).toBe(false);
  Object.assign(r, {
    status: "active",
    paid_through: future(),
    cancel_at_period_end: true,
  });
  expect(hasSellingAccess(r)).toBe(true);
  for (const status of [
    "past_due",
    "unpaid",
    "canceled",
    "incomplete",
    "paused",
  ])
    expect(hasSellingAccess({ ...r, status })).toBe(false);
  r.risk_hold = true;
  expect(hasSellingAccess(r)).toBe(false);
});
it("leaves merchandise checkout events to the existing fulfilment handler", async () => {
  expect(
    await handleBillingEvent(
      evt("checkout.session.completed", {
        id: "cs_merchandise",
        metadata: { app: "veilcode-store" },
        customer: "cus_buyer",
      }),
    ),
  ).toBe(false);
  expect(
    await handleBillingEvent(
      evt("checkout.session.expired", {
        id: "cs_cart",
        object: "checkout.session",
        metadata: { app: "veilcode-cart" },
      }),
    ),
  ).toBe(false);
});
it("requires Grow for branded catalog selling and removes Grow offers when globally paused", async () => {
  const r = row({ status: "active", plan: "launch", paid_through: future() });
  await expect(requireGrowAccess(STORE_ID)).rejects.toMatchObject({
    status: 402,
  });
  r.plan = "grow";
  await expect(requireGrowAccess(STORE_ID)).resolves.toBeUndefined();
  const html = renderToStaticMarkup(<PlanCards growAvailable={false} />);
  expect(html).not.toContain("<h2>Grow</h2>");
  expect(html).toContain("$19");
});
it("starts the trial only after readiness and creates a platform subscription without connected-account options", async () => {
  state.stores[0].workspace_trial_started_at=new Date().toISOString();
  ready.value = false;
  await expect(
    startSubscription(STORE_ID, OWNER_ID, "launch", "month"),
  ).rejects.toMatchObject({ status: 409 });
  expect(billingCustomersCreate).not.toHaveBeenCalled();
  ready.value = true;
  pricesRetrieve.mockResolvedValueOnce({
    id: "price_launch_month",
    active: true,
    livemode: false,
    currency: "usd",
    unit_amount: 1900,
    recurring: { interval: "month", interval_count: 1 },
  });
  sessionsCreate.mockResolvedValueOnce({
    id: "cs_billing",
    livemode: false,
    customer: "cus_workspace",
    url: "https://checkout.stripe.com/c/qa",
  });
  expect(
    await startSubscription(STORE_ID, OWNER_ID, "launch", "month"),
  ).toContain("checkout.stripe.com");
  expect(sessionsCreate).toHaveBeenCalledWith(
    expect.objectContaining({
      mode: "subscription",
      customer: "cus_workspace",
      subscription_data: expect.objectContaining({ trial_end: expect.any(Number) }),
      discounts: [{ coupon: "coupon_founder" }],
    }),
    expect.objectContaining({
      idempotencyKey: expect.stringContaining("workspace-subscription-"),
    }),
  );
  expect(sessionsCreate.mock.calls[0][1]).not.toHaveProperty("stripeAccount");
  expect(state.workspace_billing[0].status).toBe("none");
});
it("never grants access from a success URL or an unfinished checkout, and forbids another workspace owner", async () => {
  await expect(
    startSubscription(STORE_ID, "different-owner", "launch", "month"),
  ).rejects.toMatchObject({ status: 403 });
  row();
  state.billing_checkouts.push({
    id: "attempt",
    store_id: STORE_ID,
    livemode: false,
    stripe_session_id: "cs_billing",
  });
  sessionsRetrieve.mockResolvedValueOnce({
    id: "cs_billing",
    livemode: false,
    customer: "cus_workspace",
    mode: "subscription",
    metadata: { app: BILLING_APP, attempt_id: "attempt" },
    client_reference_id: STORE_ID,
    status: "open",
    subscription: null,
  });
  await refreshBilling(STORE_ID);
  expect(hasSellingAccess(state.workspace_billing[0] as WorkspaceBilling)).toBe(
    false,
  );
});
it("reconciles renewals from Stripe, deduplicates events, and rejects stale events for an older subscription", async () => {
  const r = row({ subscription_id: "sub_workspace" });
  billingSubscriptionsRetrieve.mockResolvedValue(sub());
  const invoice = evt("invoice.paid", {
    id: "in_workspace",
    object: "invoice",
    customer: "cus_workspace",
    parent: { subscription_details: { subscription: "sub_workspace" } },
  });
  await handleBillingEvent(invoice);
  expect(hasSellingAccess(r)).toBe(true);
  await handleBillingEvent(invoice);
  expect(billingSubscriptionsRetrieve).toHaveBeenCalledTimes(1);
  await handleBillingEvent(
    evt(
      "customer.subscription.deleted",
      { id: "sub_old", object: "subscription", customer: "cus_workspace" },
      "evt_old",
    ),
  );
  expect(r.subscription_id).toBe("sub_workspace");
  expect(r.status).toBe("active");
  expect(sendEmail).not.toHaveBeenCalled();
});
it("keeps trial history after cancellation and blocks renewal access after payment failure", async () => {
  const r = row({
    subscription_id: "sub_workspace",
    trial_used: true,
    status: "active",
    paid_through: future(),
  });
  billingSubscriptionsRetrieve.mockResolvedValueOnce(
    sub({ status: "past_due", latest_invoice: { status: "open" } }),
  );
  await handleBillingEvent(
    evt("invoice.payment_failed", {
      id: "in_failed",
      object: "invoice",
      customer: "cus_workspace",
      parent: { subscription_details: { subscription: "sub_workspace" } },
    }),
  );
  expect(hasSellingAccess(r)).toBe(false);
  expect(r.trial_used).toBe(true);
  billingSubscriptionsRetrieve.mockResolvedValueOnce(
    sub({ status: "canceled" }),
  );
  await handleBillingEvent(
    evt(
      "customer.subscription.deleted",
      {
        id: "sub_workspace",
        object: "subscription",
        customer: "cus_workspace",
      },
      "evt_cancelled",
    ),
  );
  expect(r.trial_used).toBe(true);
  expect(hasSellingAccess(r)).toBe(false);
});
it("applies refund, dispute and fraud holds through the dedicated billing Customer, ignoring other apps and modes", async () => {
  const r = row({ status: "active", paid_through: future() });
  await handleBillingEvent(
    evt("charge.refunded", {
      id: "ch_qa",
      object: "charge",
      customer: "cus_workspace",
      refunded: true,
    }),
  );
  expect(r.risk_hold).toBe(true);
  r.risk_hold = false;
  billingChargesRetrieve.mockResolvedValue({ customer: "cus_workspace" });
  await handleBillingEvent(
    evt(
      "charge.dispute.created",
      { id: "dp_qa", object: "dispute", charge: "ch_qa" },
      "evt_dispute",
    ),
  );
  expect(r.risk_hold).toBe(true);
  r.risk_hold = false;
  await handleBillingEvent(
    evt(
      "charge.refunded",
      {
        id: "ch_foreign",
        object: "charge",
        customer: "cus_other_app",
        refunded: true,
      },
      "evt_foreign",
    ),
  );
  expect(r.risk_hold).toBe(false);
  await handleBillingEvent({
    ...evt("charge.refunded", {
      id: "ch_live",
      object: "charge",
      customer: "cus_workspace",
      refunded: true,
    }),
    livemode: true,
  });
  expect(r.risk_hold).toBe(false);
});
it("opens the portal only for the authenticated workspace and restricts Grow changes while storefronts are off", async () => {
  row({ subscription_id: "sub_workspace" });
  for (const f of state.platform_features)
    if (f.key === "storefronts") f.enabled = false;
  await billingPortal(STORE_ID);
  expect(billingPortalCreate).toHaveBeenCalledWith(
    expect.objectContaining({
      customer: "cus_workspace",
      configuration: "bpc_launch",
    }),
  );
});
it("binds a re-subscription from the latest completed checkout and cannot be rebound by an old cancellation", async () => {
  const r = row({
    subscription_id: "sub_old",
    status: "canceled",
    trial_used: true,
  });
  state.billing_checkouts.push({
    id: "attempt_new",
    store_id: STORE_ID,
    livemode: false,
    stripe_session_id: "cs_new",
    state: "open",
  });
  sessionsRetrieve.mockResolvedValue({
    id: "cs_new",
    livemode: false,
    customer: "cus_workspace",
    mode: "subscription",
    metadata: { app: BILLING_APP, attempt_id: "attempt_new" },
    client_reference_id: STORE_ID,
    status: "complete",
    subscription: "sub_new",
  });
  billingSubscriptionsRetrieve.mockResolvedValue(sub({ id: "sub_new" }));
  await refreshBilling(STORE_ID);
  expect(r.subscription_id).toBe("sub_new");
  expect(hasSellingAccess(r)).toBe(true);
  expect(r.trial_used).toBe(true);
  await handleBillingEvent(
    evt(
      "customer.subscription.deleted",
      { id: "sub_old", object: "subscription", customer: "cus_workspace" },
      "evt_old_cancel",
    ),
  );
  expect(r.subscription_id).toBe("sub_new");
  expect(r.status).toBe("active");
});
