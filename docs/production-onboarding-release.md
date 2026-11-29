# Production onboarding release — 29 November 2026

## Release scope

Release the staging-reviewed workspace isolation, verified authentication and recovery, independent storefront routes, domain management and purchase journal. Keep public signup and live domain purchases closed until their explicit approval requests are answered. Keep live Stripe account linking disabled while Stripe withholds the live OAuth client ID.

The README is deliberately unchanged.

## Verification completed

- 486 tests across 50 files, TypeScript and affected-file ESLint passed. The added live-registrar timeout test proves an unanswered registration is retained as uncertain and is neither bought again nor refunded blindly.
- Real staging verification established two independent workspaces, private file namespaces, draft/public boundaries, management pages, assistant isolation, foreign-workspace denials and preservation of the original store owner.
- Staging OAuth start, browser/workspace state binding, foreign callback rejection, cancellation and replay checks passed. Merchant consent and a connected-merchant hosted payment remain outstanding.
- Hosted staging domain checkouts covered decline/retry, successful simulated registration, registration failure/full test refund and uncertain registration/reconciliation. No real domain was registered.
- The approved staging email alias completed confirmation and received its own workspace. Synthetic recovery sessions and replacement-password login passed; real recovery-email delivery and a user-chosen replacement password remain unverified.
- Production workspace and domain-journal SQL checks passed inside rollback transactions. The journal fixture now tests a foreign product without attempting to assign a second store to an existing owner.

## Production database and provider configuration

The reviewed migrations were applied additively to production. Remote migration timestamps differ from the source filenames; do not replay them with a blind database push.

| Source migration | Production migration version |
| --- | --- |
| `20261127050414_domain_purchase_operations.sql` | `20261129031130` |
| `20261127053522_domain_purchase_simulation_scenarios.sql` | `20261129031138` |
| `20261128202846_workspace_onboarding.sql` | `20261129031145` |

The staging-only private backup table is absent from production. Security advisors reported no new errors; intentional server-only RLS tables have no browser policies. The existing leaked-password-protection advisory remains.

Production Auth now uses `https://pod.veilcode.studio`, allows only the reviewed confirmation/reset callback URLs, requires email confirmation and uses a 12-character minimum password. Existing MFA/email settings were preserved. Public signup remains disabled; enabling it was rejected by automatic approval review pending specific user approval. The application production signup flags remain closed as well.

The production platform Stripe webhook now also receives `checkout.session.async_payment_failed`, preserving its existing completion, asynchronous-success and expiration events. The connected-account webhook was preserved. No secrets were rotated or exposed.

The production Connect setting has the matching live application ID, but Stripe's live OAuth dashboard explicitly says **Unavailable**, with OAuth disabled pending platform-profile completion or review. `STRIPE_CONNECT_ENABLED=false` remains intentional; an internal application ID cannot bypass this restriction.

Automatic approval review also rejected setting `DOMAIN_PURCHASE_MODE=live`, citing the earlier staging requirement and absence of a real registration test. No workaround was attempted. Live purchasing remains disabled pending the explicit user answer; deployment of its tested implementation does not enable charging or registration.

## External acceptance still required

- Approve public production signup and live domain purchasing separately, then apply their narrowly scoped flags/configuration and redeploy.
- Resolve Stripe's platform profile/review requirement, save the production OAuth callback, enable Connect and verify merchant consent plus a connected-account payment/order/email/download.
- Sign in to Hostinger and add only the unused `store-preview.answersteady.com` CNAME: name `store-preview`, target `026cb6b5ac77fcc4.vercel-dns-017.com`, TTL `300`. The browser was signed out and no active DNS connector was available. Preserve the apex, `www`, mail and current website. Removal/reconnect passed; DNS/HTTPS/routing remain pending.
- Complete the real recovery-email/inbox test. Do not change the user's password on their behalf.
- A real non-refundable registrar test requires approval of the exact domain and spending limit. Registrar prices currently have no added platform fee; processor costs are absorbed.

## Deployment evidence

Production build and promotion identifiers will be recorded after verification. Existing production deployment `dpl_3vx5kx3AEFK8crRpGrAMKHzwZHKo` at commit `4337f5762b61e875ad014e26ac60c1afd5576550` is the rollback target.
