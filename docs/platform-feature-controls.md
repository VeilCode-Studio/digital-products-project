# Platform feature controls

The platform owner opens `/admin/platform` with the normal account login. The owner is the verified Supabase Auth user whose ID equals the server-only `OWNER_USER_ID`; editable user metadata, workspace ownership and assistant permissions never grant platform access. No additional password or browser-held administrative credential is introduced.

The panel controls Storefronts, AI assistants, Product research and Domain shopping. All start enabled. Settings are scoped to the deployment's validated environment and its Supabase database. Production cannot select staging through a request parameter or vice versa. Use the staging host to manage staging and the production host to manage production.

Turning a feature off requires the exact word `DISABLE`, a reason and the current revision. Updates and audit entries commit in one locked database transaction. Concurrent or stale submissions return 409. The audit retains actor ID, environment, feature, prior/new values, revision, reason and timestamp. Client roles have no table or RPC access; the service role has no audit update/delete privileges.

## Enforcement

- Storefronts: Proxy rejects canonical sites, external previews, studio routes, site-media routes, legacy catalog routes and cart creation before feature data work. Service guards also block studio mutations, catalog-product edits/uploads, public catalog assets, previews, catalog checkout and assistant storefront tools. Standalone stores/downloads continue. Disabled storefronts are omitted from navigation and onboarding choices.
- AI assistants: Existing tokens cannot access MCP. New OAuth grants, exchanges, registrations, personal tokens and scope expansions stop. Revocation remains available. Feature-specific MCP tools are omitted at server construction and rechecked when invoked; storefront preview resources are guarded. Data and token expiry dates are preserved.
- Product research: Research reads/writes, creation from ideas, supplier discovery and ad discovery stop. Generic product creation and order operations continue. Secondary pages omit research data instead of failing.
- Domain shopping: Availability searches, purchase previews and new Stripe checkout sessions stop. Existing domain connections and paid registration/refund/recovery continue. The search UI is hidden while purchase result/history paths remain accessible.

Paid-order webhooks, fulfilment, refunds/cancellation, receipt/status pages and existing download grants deliberately bypass the storefront switch. Turning off a sales feature must not strand paid orders. The daily scheduler currently performs shared fulfilment, price monitoring, review and paid-domain recovery work; no dedicated storefront scheduler runs. These existing-order operations are retained rather than disabling the shared cron.

## Resource and cache limits

The backend reads a small server-only configuration table and caches its complete snapshot for five seconds per process/environment. Concurrent reads are coalesced. The panel clears its process cache after a change and invalidates affected Next.js destinations; other processes pick up changes on the next evaluation after cache expiry. Missing/incomplete settings and refresh failures fail closed. Live switches require no redeploy and no third-party flag-management secret.

Disabled feature entry points reject requests before supplier, registrar, Stripe, storage or feature queries wherever the route identifies the module. Generic product routes need a minimal ownership/membership lookup to distinguish catalog items from standalone items. Already-open browser navigation refreshes on reload; server checks remain authoritative. Requests already in progress may finish.

This is an operational pause, not decommissioning. Shared hosting, retained database/storage data, flag checks and rejected traffic still consume resources. Public Supabase/CDN media already issued cannot be withdrawn by an application flag; private image links remain valid until their short expiry. Separate infrastructure/access changes are needed to eliminate those remaining costs. Pausing does not delete content, purchase domains, alter DNS or detach Stripe accounts.

## Deployment and verification

Apply `20261130153012_platform_feature_controls.sql` and `20261130160956_platform_feature_audit_grants.sql` in order. The second explicitly removes inherited Supabase service-role table defaults before granting the intended audit permissions. Run `tests/platform-features.sql` in its rollback transaction, unit/API regression tests, TypeScript and lint. Verify the owner panel and another merchant's rejection, all off/on paths, history, and preserved paid-order handling. Leave all production features enabled after release.
