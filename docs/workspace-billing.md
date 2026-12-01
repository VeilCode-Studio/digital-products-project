# Workspace subscriptions

There is no free plan. A workspace receives a single 14-day trial from creation;
existing workspaces receive a transition trial when the trial migration runs.
Expired workspaces keep login, billing, existing exports and paid-order handling.
Admin mutations and assistant tools require an active trial or subscription.
Launch is USD 19/month or
190/year. Grow is USD 39/month or 390/year and is offered only while the global
Storefronts feature is available. Branded storefront publishing and sales require
Grow; other supported product sales require Launch or Grow. The platform charges
no merchant transaction fee. Stripe processing fees, domains and external AI
assistant subscriptions are separate.

Checkout uses the remaining workspace trial rather than starting another 14 days.
Stripe can round a short remainder up to whole days; the exact first charge is
shown before confirmation. Product and payment readiness still apply to publishing
and selling. All existing workspaces use the same rules. No subscription or charge
is created automatically for an existing owner.

## Configuration

The server-only `billing_config` row is selected by the Stripe key's live/test
mode. `enabled` is the rollout switch. Configure four Price IDs under
`launch_month`, `launch_year`, `grow_month`, `grow_year`, the launch-only customer
portal configuration, the Grow-capable portal configuration, and the optional
founder coupon. Live and test resources must never be mixed. Configuration and
state query failures fail closed; a deliberately disabled rollout switch bypasses
the subscription selling check.

The Stripe platform API credential needs access to Customers, Prices, Checkout
Sessions, Subscriptions, Customer Portal sessions and Charges. Catalog and portal
configuration provisioning is an operator task. Existing merchant Accounts v2
permissions and connected-account Checkout permissions remain necessary.

Workspace subscriptions use dedicated platform Customer objects, without a
connected-account request option. Merchant customer orders retain their existing
direct-charge routing to the merchant's Stripe account. The subscription
Customer-to-workspace association is server-owned and isolated by mode.

Automatic tax is disabled because the owner confirmed no registrations. Before
enabling it, complete Stripe Tax settings, product tax classification and the
appropriate registrations, then verify an actual tax calculation. Price tax
behavior is exclusive; automatic tax collection is not presently claimed.

## Lifecycle and security

The signed platform `/api/stripe-webhook` handles subscription created, updated,
deleted, paused, resumed and trial-ending events, paid/failed/action-required
invoices, billing Checkout completion/expiry, full charge refunds, disputes and
early fraud warnings. The connected-account endpoint remains dedicated to
merchant order events. Other apps' platform Customer events are ignored.

Snapshots are retrieved from Stripe rather than trusted from a success URL.
Updates retain the one-time trial history and compare observation times. A new
subscription must match the workspace's current completed Checkout Session;
old subscription events cannot rebind it. The event journal is immutable to the
application role, with deduplication and retry on processing failure.

Only a current trial or paid active period unlocks selling. Failed, unpaid,
cancelled, incomplete and paused subscriptions are blocked. Cancellation at the
end of a paid period keeps access until that period ends. Full refunds, disputes
and fraud warnings put the dedicated billing Customer's workspace on a persistent
risk hold. An operator must investigate and resolve the underlying Stripe issue
before explicitly clearing that hold; lifecycle events never clear it.

New publishing and new application checkouts are checked server-side, including
assistant publishing paths. Existing paid-order fulfilment,
downloads and refunds remain available. Previously created external payment
links or Checkout Sessions can still complete; do not confuse blocking new
application requests with revoking a payment link already held by a shopper.
Draft creation and editing require a current trial or subscription too; stored data
and existing paid orders are retained when workspace functionality is locked.

## Founding offer and usage

A transaction lock limits founding reservations to 50 per mode. Paid claims
always occupy a place; uncompleted reservations expire. Checkout parameters are
frozen and retried with the same Stripe idempotency key. Unknown creation results
older than 23 hours require operator reconciliation; never blindly retry after
Stripe's idempotency retention. Hosted Checkout expires after 24 hours.

The optional coupon discounts monthly Launch by USD 4 for 12 months from the
subscription start, including the trial. Thus the advertised USD 15/month first
year becomes USD 19/month afterwards. It does not apply to yearly Launch or
Grow. Cancelling a previously paid founding subscription does not restart the
offer. Checkout displays the final discount and amount.

Billing displays product count, saved research count and managed storage size.
These are usage indicators, not enforced quotas or promises of unlimited use.
This release has no automatic overage billing.

## Verification

`tests/billing.test.tsx` covers readiness, mode/ownership separation, grants and
revocation, risk holds, re-subscription, direct-charge separation and portal
availability. `tests/billing.sql` is a rollback-only database check of ownership,
client grants, founder capacity, snapshot ordering and trial persistence.

Staging must also pass signed-webhook lifecycle tests with Stripe test Customers,
test clocks and test payment methods. Never run those tests with a live key.
Subscription terms are published at `/subscription-terms`; the retail `/terms`
page remains scoped to shop purchases.
