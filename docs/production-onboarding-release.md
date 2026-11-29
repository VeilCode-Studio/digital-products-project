# Production onboarding release — 29 November 2026

## Release scope

Release the staging-reviewed workspace isolation, verified authentication and recovery, independent storefront routes, domain management and purchase journal. The owner subsequently explicitly approved real domain purchases in production, and `DOMAIN_PURCHASE_MODE=live` is now configured for the production deployment. Public signup remains closed pending its separate approval. Keep live Stripe account linking disabled while Stripe withholds the live OAuth client ID.

The README is deliberately unchanged.

## Verification completed

- 486 tests across 50 files, TypeScript and affected-file ESLint passed. The added live-registrar timeout test proves an unanswered registration is retained as uncertain and is neither bought again nor refunded blindly.
- Real staging verification established two independent workspaces, private file namespaces, draft/public boundaries, management pages, assistant isolation, foreign-workspace denials and preservation of the original store owner.
- Staging OAuth start, browser/workspace state binding, foreign callback rejection, cancellation and replay checks passed. Merchant consent and a connected-merchant hosted payment remain outstanding.
- Hosted staging domain checkouts covered decline/retry, successful simulated registration, registration failure/full test refund and uncertain registration/reconciliation. No real domain was registered.
- The approved staging email alias completed confirmation and received its own workspace. Synthetic recovery sessions and replacement-password login passed. The signed-in Gmail inbox also shows both the confirmation email and the requested recovery email for that alias. A user-chosen replacement password remains an optional manual acceptance step.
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

Automatic approval review initially rejected setting `DOMAIN_PURCHASE_MODE=live`, citing the earlier staging requirement and absence of a real registration test. The owner then explicitly approved enabling real purchases in production. The production-only variable was successfully applied following that approval. The deployed flow collects the reviewed domain, price, registrant contact and terms before redirecting to live Stripe Checkout. Enabling the feature does not authorize the agent to buy a test domain; a real registrar transaction remains unverified until a specifically authorized purchase is completed.

## External acceptance still required

- Approve public production signup, then apply its narrowly scoped Auth/application configuration and redeploy. Live domain purchasing has received its explicit approval and production configuration.
- Resolve Stripe's platform profile/review requirement, save the production OAuth callback, enable Connect and verify merchant consent plus a connected-account payment/order/email/download.
- Sign in to Hostinger and add only the unused `store-preview.answersteady.com` CNAME: name `store-preview`, target `026cb6b5ac77fcc4.vercel-dns-017.com`, TTL `300`. The browser was signed out and no active DNS connector was available. Preserve the apex, `www`, mail and current website. Removal/reconnect passed; DNS/HTTPS/routing remain pending.
- If desired, finish the recovery flow with a user-chosen replacement password. Delivery is verified; do not change the user's password on their behalf.
- A real non-refundable registrar test requires approval of the exact domain and spending limit. Registrar prices currently have no added platform fee; processor costs are absorbed.

## Deployment evidence

Application release commit: `91ca97605efb3df01df2ec775e09d226bb9b897c`. The clean-checkout production candidate `dpl_HucBGJvJAoqGgMHJ1iiWiPbb8VRL` passed 25 public-page and access-control checks before promotion. The same checks passed on `https://pod.veilcode.studio` after promotion. The production branch was then fast-forwarded without rewriting history; its build `dpl_6nSWPW8yRP5rETSWQGitD4hQQxY6` is READY and verified as the deployment assigned to the production domain at that commit.

Authenticated production browser checks loaded domain management, store settings, the digital catalog and order history without errors. Both originally reported domain names return **Available** with quotes: `leadtokickoff.com` $6.99 registration / $12.03 renewal, and `leadtokickoff.store` $1.49 / $44.00, each quoted for one year. Availability and prices can change. The input and search button align. Entering an owned hostname enables Connect domain; clearing it disables the action with explanatory text. The connection field was cleared after the check and no production DNS mapping was created. The original store still uses its current Stripe payment account while new account linking stays disabled.

Existing production deployment `dpl_3vx5kx3AEFK8crRpGrAMKHzwZHKo` at commit `4337f5762b61e875ad014e26ac60c1afd5576550` remains the previous-release rollback target. Database changes were additive; review their compatibility before any future rollback. This document's final evidence update changes documentation only.
