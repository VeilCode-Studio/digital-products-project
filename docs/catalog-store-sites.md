# Storefront studio

Each workspace can publish a Spotlight store or a Catalog store from `/admin/site`. Existing product editors, orders and URLs remain available. Existing stores are unchanged until their owner publishes a storefront.

The setup choice appears during signup and can also be made in the setup guide. Spotlight centers the homepage on one product. Catalog supports physical and digital products, collections, category pages, navigation and custom content pages.

## Visual authoring

The builder uses the same homepage renderer as the public storefront. A starting direction is composed from the merchant brief and workspace identity. Merchants can change layouts, colors, heading/body fonts, image aspect ratio, corner softness and product columns, upload a logo and homepage image, choose product photography, curate featured products, and enable/reorder homepage sections. Color contrast is validated before saving. Drafts and published configuration are separate; optimistic revisions prevent lost updates.

Collections accept products from their own workspace only. Draft products are available in the builder and omitted from public product data. Page content is plain text, escaped by React. Navigation targets are constrained to configured internal destinations. No arbitrary HTML, CSS or JavaScript is accepted.

## Commerce

A shared, per-store browser bag supports digital downloads and physical variants. The server validates product ownership, published status, variants, quantities, prices, currency, download availability and delivery information. Digital products have quantity one. Physical quantities use the product's configured bundle offers. A cart supports up to 20 distinct selections and one currency. Physical delivery retains the application's existing US/USD support; one standard delivery charge is calculated per distinct shipping profile.

The reservation freezes the cart and merchant payment connection before Stripe Checkout. Retries reuse the reservation. Independent merchants require their ready Accounts v2 connection and receive direct charges. Disconnect and verification failures never select the platform account. The original shop alone retains its established platform-account behavior.

Only signed payment webhooks fulfill orders. Fulfillment retrieves current payment state and all line items from Stripe in the same account scope and verifies them against the reservation. A mixed purchase produces one order with physical item snapshots and independent digital download grants. Existing fulfilment, tracking, refund and owner resend paths remain available. Download grants expire after 14 days, allow five downloads each and stop after cancellation/full refund. Receipt pages show confirmation state rather than assuming a browser return means payment succeeded.

## Domains and search

An owned domain may target the entire storefront in Domains. NULL `store_domains.product_id` identifies that target, protected by a unique per-store index. Existing product domain assignments retain their verification and routing behavior. Whole-store routing allows only public storefront paths and required shopper APIs; other tenants and management routes are excluded. DNS and certificate verification use the existing provider implementation. Domain registration retains the existing product-target purchase flow.

## Deployment

Apply `20261130045918_catalog_store_sites.sql` to staging first. The new download table and function are server-only, with RLS enabled and public/client grants revoked. No new secret or AI API credential is required. Validate unit tests, TypeScript, lint, responsive browser interactions, draft isolation and real staging save/upload behavior before release. Do not alter existing live store content while testing.
