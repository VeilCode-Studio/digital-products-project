# Store domains

This release connects one primary hostname to each digital product or physical storefront. Physical storefronts are product records under the configured owner store. The Domains page is at `/admin/domains`; both product editors link to it.

## Staging first

Apply `supabase/migrations/20261126185410_store_domains.sql` to preview first, then production before enabling domain management there. The table uses RLS with no browser grants or policies; access is server-only. The migration is now applied in both environments with matching history versions.

In the staging branch's Vercel Preview environment, set:

```dotenv
CUSTOM_DOMAINS_ENABLED=true
DOMAIN_PURCHASE_PREVIEW=true
DOMAIN_TEST_PAYMENTS=true
DOMAIN_PREVIEW_BRANCH=staging
DOMAIN_VERCEL_PROJECT_ID=<project ID>
DOMAIN_VERCEL_TEAM_ID=<team ID>
DOMAIN_VERCEL_TOKEN=<server-only scoped credential>
```

`DOMAIN_PURCHASE_PREVIEW=true` enables domain search in production. Production does not set `DOMAIN_PREVIEW_BRANCH`. Search uses Vercel's public Registrar search API and works without the provisioning credential. Connections remain disabled until all three provider variables exist. Never reuse a token in client code or log it.

Staging supports review and real Stripe sandbox Checkout. Production always rejects the sandbox payment endpoint.

## Buying domains (live)

`DOMAIN_PURCHASE_MODE=live` in production sells real domains; `sandbox` simulates the registrar with Stripe test cards.

**The access key.** `DOMAIN_VERCEL_TOKEN` must be a Vercel token for the whole team (scope: the team, All Projects). A token limited to one project can connect domains but Vercel refuses it with a 403 when it buys one. The Stripe key needs write access to PaymentIntents and Refunds.

**The order of things** (`lib/domain-purchase-fulfillment.ts`):

1. Before checkout, `requireDomainSales()` checks that our accounts can buy and charge, and the domain, price and term are quoted again.
2. Stripe holds the card (`capture_method: manual`). Nothing is charged.
3. Availability, price and access are checked once more, then the registrar order is sent. It is never sent twice.
4. Registered: the hold is charged. Failed: the hold is released. Neither known yet: the 5-minute job asks again. If the registrar never answered, the domain is looked up in the Vercel account.
5. A hold lasts about 7 days, so an order still pending on day 5 is charged then, and refunded once if it later fails.

Purchases from before 1 January 2027 were charged at checkout (`capture_method: automatic`) and are refunded instead.

**When buying stops** (`lib/domain-sales.ts`). A permission or account refusal closes domain sales for every merchant and alerts the platform owner. Vercel has no "may this key buy?" question, so the check reads the key's details, looks up an order that can't exist, and lists the team's domains. It can't see everything, such as a missing payment method on the Vercel account. Sales reopen by themselves when the check that failed passes. If an order was refused although the check passed, only "Check now" in Platform controls reopens them.

**Records.** `failure_code` and `failure_message` keep the registrar's own words, without contact details or keys. `refund_kind` says how the money went back: `released` (never charged), `reversed` (the charge disappears) or `refunded` (a credit in 5 to 10 business days). Merchants see the same on the Domains page and in one email. Orders only a person can finish raise the `domain_orders` alert.

**Prices** (`lib/domain-price.ts`, approved 1 January 2027): Vercel's price plus the card fee plus about $2, rounded up to end in .99. `amount` is what the merchant pays and `registrar_amount` is what Vercel charges us; orders and price checks use the second. Never change the rule without the owner's approval.

**Renewals** (`lib/domain-renewal.ts`) are a second row in `domain_purchases` with `kind = 'renewal'`, and go through the same hold, order, charge, release and alerts. The merchant starts each one; every order is sent with automatic renewal off. Renewing is open from 90 days before the end until 30 days after it. `renews_from` is the expiry before the renewal: an unanswered order counts as done only when Vercel's date has moved by a term.

**Expiry and reminders** (`lib/domain-expiry.ts`). The registration row keeps `expires_at`. The daily job asks Vercel for the date again and emails the owner 30, 14, 7 and 1 day before the end and once after it. `expiry_notice` keeps the last one sent. Vercel also emails the platform's own account about 60 and 35 days before.

## Sandbox payment flow

1. Search an available domain and open its review dialog.
2. Continue to test payment. The server rechecks availability, registration cost, renewal estimate and term, then creates an idempotent Stripe test Checkout session using the server's price. Test renewal preference is metadata only.
3. Stripe collects test card details on its hosted page. Use `4242 4242 4242 4242` for success or `4000 0000 0000 0002` for a decline, with any future expiry and any three-digit CVC. A declined card can be retried in the same session.
4. After returning, the server retrieves Stripe's session and expanded PaymentIntent. Success requires a paid, completed session belonging to the authenticated owner, deployment and store, with matching USD amount. Declines, processing, pending and expired sessions have separate states. Return query parameters never prove payment. A request-scoped HTTP-only cookie locates the session after cancellation; cancellation alone never means payment failed.
5. The result screen briefly polls Stripe and offers an explicit status check or return to an open Checkout session. Domain registration remains explicitly off. Signed webhook events for these sandbox sessions are acknowledged without creating merchandise orders, sending fulfillment emails or calling a registrar.

Search first uses the combined Registrar search endpoint. Its negative result can also mean a lookup or pricing failure, so the server falls back to the exact-domain availability endpoint before reporting unavailability. Confirmed available names get domain-specific pricing when needed. Failed availability checks return an unknown state; failed pricing never changes an available domain into an unavailable one. Only complete numeric registration/renewal quotes can enter the purchase rehearsal.

## Existing domains

1. Choose the product and enter a hostname without a URL scheme or path.
2. The server reserves a unique hostname/product mapping before adding it to Vercel. Preview assignments explicitly target the staging branch; existing assignments are never forcibly moved.
3. Add the DNS values displayed by the provider. Preserve existing email/DNS records.
4. Check connection in the domain's side panel. A pending domain shows "DNS required" until its records can be seen on the internet, then "Verifying" until HTTPS answers. Activation requires provider ownership verification, correct DNS, and a successful HTTPS connection to the address, which only works with a valid certificate. Until then the domain stays pending. The check needs no account-wide access, so a token limited to this project can connect domains; buying domains and adding DNS records automatically act on the whole team and need a team token.
5. Published products resolve at the domain root. Drafts remain private on the platform. A domain change does not reconfigure transactional email, webhooks, OAuth, or owner login.

If provisioning times out, the pending row is retained for reconciliation. Check connection before retrying. A failed initial add can be removed and retried; removing a pending row with no provider assignment is safe. Removal disables routing first, removes only the matching environment's project assignment, and then removes the mapping. It never cancels registration or changes the customer's DNS zone.

Routing blocks management APIs and other product pages on custom domains. Shopper requests require the custom host's own Origin and matching product. Platform requests retain their existing origin checks. Browser checkout returns use the product's active custom domain; checkout reservations retain the deployment's APP_URL for existing webhook isolation. Download, review, cancellation-email, and OAuth links continue to use the platform origin.

## Review checks

- Desktop and mobile domain settings; keyboard navigation and confirmation dialogs.
- Live search, unavailable/unknown result, registration versus renewal costs, premium domains, and sandbox success/decline/retry/cancel states.
- Missing provider configuration, pending DNS, missing/expired certificate, and cross-environment rejection.
- Custom root/policy/checkout paths, blocked management APIs, and cross-product checkout rejection.
- Both environments require owner authentication and the platform Origin for mutations. Search/quote review require the preview feature flag. Sandbox payment creation additionally requires the staging-only flag and a test key; neither path can register domains or take real money.

References: [Vercel custom domains](https://vercel.com/docs/platforms/multi-tenant-platforms/configuring-domains), [Registrar API](https://vercel.com/docs/domains/registrar-api).

## Search correction

Reproduced a false negative for `leadtokickoff.store` through the deployed staging search while direct Registrar checks confirmed it available. The combined endpoint does not distinguish unavailability from unsuccessful checks. Added exact-domain availability/pricing fallback and separate available, unavailable, and unknown UI states, including available-without-pricing. Also observed a 500 from an exact availability lookup; that now produces an unknown result instead of claiming the name is unavailable. Regression coverage includes the reported `.store`/`.com` names, provider failures/rate limits, malformed/missing search results, and incomplete pricing. The full suite now has 371 passing tests across 38 files.

## Purchase dialog review

Replaced the full-width purchase popup with a centered 480px maximum-width dialog, grouped domain/price summary, prominent preview total, concise copy and balanced actions. The shadcn Dialog/Checkbox/Button controls remain in use. Price-check errors now stay inside the open dialog. Browser-checked the real interactive component on desktop and in a 390px iframe, including renewal selection, inline error rendering and Escape dismissal. Temporary review routes were removed before deployment. Domain buying remains simulated and production remains unchanged.

## Staging verification — 26 November 2026

- Preview migration applied and checked: RLS enabled, anonymous reads denied, authenticated writes denied, service role allowed. Production schema unchanged.
- Deployed page returned 200 to an authenticated preview-owner session, showed the staging purchase panel, and loaded domain records successfully. Anonymous domain actions returned 401; an unrelated Origin returned 403.
- Live availability search returned a registration and renewal quote. The deployed rehearsal rechecked that quote and returned `simulated: true`, `charged: false`, `registered: false`. No registration or email was sent. The temporary test session was signed out afterward.
- Full test suite: 361 tests across 37 files. Lint and production build passed; the build retained an existing homepage filesystem-tracing warning.
- Desktop and 390px mobile layouts inspected using isolated fixtures of the real components. Browser access to staging itself remains protected by Vercel login.
- Real domain provisioning still requires `DOMAIN_VERCEL_TOKEN` in the staging branch's Preview scope and a user-owned test domain. No real DNS/HTTPS connection has been accepted end to end yet.
- The preview security advisor also reported existing unrelated findings: a backup table without RLS and disabled leaked-password protection. The new server-only domain table follows the project's intentional no-browser-policy model. See [RLS guidance](https://supabase.com/docs/guides/database/database-linter?lint=0013_rls_disabled_in_public) and [password protection guidance](https://supabase.com/docs/guides/auth/password-security#password-strength-and-leaked-password-protection).
