# Stripe merchant accounts (Accounts v2)

Merchant setup creates a v2 Core Account with a merchant configuration, full Stripe Dashboard access and Stripe as fee collector, loss collector and requirements collector. It uses Stripe-hosted v2 Account Links. OAuth client IDs and the Standard OAuth toggle are not used.

## Environment configuration

Use the platform secret key for the corresponding live account or isolated sandbox. Set `STRIPE_CONNECT_ENABLED=true` only after both webhook destinations are configured:

- Snapshot Connect destination: `/api/stripe-connect-webhook`, events from connected accounts. Keep checkout completed, async payment succeeded and expired events. Store its signing secret in `STRIPE_CONNECT_WEBHOOK_SECRET`.
- Thin v2 destination: `/api/stripe-connect-events`, events from `@accounts`: `v2.core.account[requirements].updated`, `v2.core.account[configuration.merchant].capability_status_updated`, `v2.core.account.closed`. Store its separate secret in `STRIPE_CONNECT_V2_WEBHOOK_SECRET`.

Both secrets are server-only. Never share them, account links or callback state in logs. Protect staging webhooks with the existing Vercel automation bypass when deployment protection is enabled.

## Account and payment lifecycle

The merchant chooses a supported business country; Stripe confirms platform/country eligibility. Durable `stripe_onboarding_accounts` records freeze creation parameters and provide per-store/mode idempotency keys. An unresolved creation older than 23 hours needs support review against Stripe before retrying; do not delete its reservation blindly. A validation error can release an uncreated reservation.

The authenticated callback verifies the browser nonce, store owner, account metadata, mode, country, Dashboard and responsibility settings. It retrieves capabilities from Stripe; returning from onboarding does not prove readiness. Both card payments and payouts must be active. Store locking makes activation and disconnect atomic. Refresh links regenerate only after authentication and state validation.

Direct charges continue using `stripeAccount` on the merchant's account. Independent stores without a ready connection fail closed. The original shop alone retains its existing platform account behavior when it has never connected an account.

Disconnect pauses new checkout locally and invalidates outstanding onboarding returns. It does not close a financial account. Reconnect reuses that store's v2 account. Stripe manages the account and compliance in its Dashboard. Existing OAuth connections require reconnecting; historical account IDs and orders remain available for delivery and refunds.

## Release verification

Run TypeScript, lint and the full tests. Apply the additive migration in staging, configure sandbox webhook secrets, deploy and verify a real sandbox Account and Account Link. Validate production configuration without creating live accounts or moving funds. The merchant completes their own live onboarding.

## Linking an existing Stripe account (optional)

When Connect OAuth is available, the shared Connect Stripe action sends sellers to Stripe to choose an eligible existing business account or create an account there. Accounts v2 handles new-account setup when OAuth is unavailable and continues an existing Accounts v2 setup. Configure the mode-specific `STRIPE_CONNECT_CLIENT_ID`, enable OAuth under Stripe Connect > Onboarding options > OAuth, and register `<APP_URL>/api/admin/payments/stripe/oauth-callback`. Live mode also requires `STRIPE_CONNECT_OAUTH_LIVE=true`. A restricted Stripe key needs Connect OAuth write access for the callback's code exchange.

The one-time state is bound to owner, store and mode (flow `oauth`). The callback exchanges the code once, checks the account's mode, reads the account from Stripe and activates it atomically (`activate_oauth_link_connection`), stored as `integration = 'oauth_link'`. These are ordinary Standard accounts: checkout uses the same `stripeAccount` direct charges, status is refreshed through the v1 account API, and `account.application.deauthorized` pauses the store. The retired `oauth` value still means a legacy connection that must reconnect.
