# Storefront studio

Each workspace can create multiple independent Spotlight or Catalog storefronts from `/admin/site`. Each has a separate studio at `/admin/site/<storefront-id>`, catalog membership, collections, design, revision and publication state. A workspace remains the billing/payment identity. Existing product editors and paid order snapshots remain available.

The setup choice appears during signup and can also be made in the setup guide. Spotlight centers the homepage on one product. Catalog supports physical and digital products, collections, category pages, navigation and custom content pages.

## Visual authoring

The builder uses the same homepage renderer as the public storefront. A starting direction is composed from the merchant brief and workspace identity. Merchants can change layouts, colors, heading/body fonts, image aspect ratio, corner softness and product columns, upload a logo and homepage image, choose product photography, curate featured products, and enable/reorder homepage sections. Color contrast is validated before saving. Drafts and published configuration are separate; optimistic revisions prevent lost updates.

`site.productIds` is the full catalog; `featuredIds` only curates the homepage. Collections and hero selections must be subsets of the catalog. `products.storefront_id` assigns an item to one storefront, and those items are managed inside that studio rather than appearing as standalone stores/downloads. New editor and assistant catalog creation attach membership atomically. An available standalone product may be selected into a storefront when saving; another storefront cannot claim it. Removing an item from the shop does not convert it back to a standalone store.

Draft products are available in the builder and omitted from public product data. Page content is plain text, escaped by React. Navigation targets are constrained to configured internal destinations. No arbitrary HTML, CSS or JavaScript is accepted.

## Addresses and previews

Published storefronts use `/sites/<storefront-id>` with shop, collection, content and product pages underneath. Existing `/shops/<workspace-id>` remains a primary-storefront compatibility address. Proxy routing supplies a validated storefront identifier and rejects products assigned to another storefront, including standalone products. Catalog data, related suggestions, asset visibility and checkout all enforce publication and membership.

“Preview storefront” opens a shareable external draft URL without requiring admin login. Anyone holding that unguessable link can view the latest saved draft for seven days. The database stores only a SHA-256 hash; links can be revoked using the admin API or assistant tool. Expired links and deleted storefronts return 404. Preview responses are private/no-store, noindex and no-referrer. Product images are presentation-only; downloadable files and payments are unavailable. Compatible assistants can still render the MCP Apps preview and can list/select storefronts explicitly.

## Commerce

A separate browser bag per storefront supports digital downloads and physical variants. The server validates storefront membership, product ownership, published status, variants, quantities, prices, currency, download availability and delivery information. The reservation and Stripe metadata retain the storefront ID. Digital products have quantity one. Physical quantities use the product's configured bundle offers. A cart supports up to 20 distinct selections and one currency. Physical delivery retains the application's existing US/USD support; one standard delivery charge is calculated per distinct shipping profile.

The reservation freezes the cart and merchant payment connection before Stripe Checkout. Retries reuse the reservation. Independent merchants require their ready Accounts v2 connection and receive direct charges. Disconnect and verification failures never select the platform account. The original shop alone retains its established platform-account behavior.

Only signed payment webhooks fulfill orders. Fulfillment retrieves current payment state and all line items from Stripe in the same account scope and verifies them against the reservation. A mixed purchase produces one order with physical item snapshots and independent digital download grants. Existing fulfilment, tracking, refund and owner resend paths remain available. Download grants expire after 14 days, allow five downloads each and stop after cancellation/full refund. Receipt pages show confirmation state rather than assuming a browser return means payment succeeded.

## Domains and search

An owned domain may target any owned storefront in Domains. `store_domains.storefront_id` identifies that target, protected by a unique per-storefront index and a composite workspace foreign key. Existing standalone product domain assignments retain their verification and routing behavior. Whole-store routing allows only public storefront paths and required shopper APIs; other storefronts, tenants and management routes are excluded. DNS and certificate verification use the existing provider implementation. Domain registration retains the existing product-target purchase flow.

## Deployment

Apply `20261130045918_catalog_store_sites.sql`, followed by `20261130104648_multiple_storefronts.sql`, to staging first. The latter migrates every existing workspace design to a primary storefront, deriving membership from its explicit catalog or curated featured/collection/hero selections. Only legacy designs without any selection fall back to the workspace catalog. Existing publication state and revisions are preserved. New storefront and preview tables/functions are server-only, with RLS enabled and public/client grants revoked. No new secret or AI API credential is required. Validate unit tests, `tests/multiple-storefronts.sql` in its rollback transaction, TypeScript, lint, responsive browser interactions, draft isolation and real staging save/upload behavior before release. Do not publish existing merchant drafts while testing.
