# Password recovery layout

Files: `app/auth/[screen]/page.tsx`, `app/auth/account.css`, `components/account-form.tsx`, `components/ui/card.tsx`. Added 2026-11-29.

Password recovery and new-password screens use a centered shadcn Card, constrained to 460px, on a soft gray canvas. Keep the existing brand header, a quiet key icon, concise instructions, 50px fields and primary action, and a 44px back-to-sign-in link together. Use 36px card padding on desktop and 24px horizontal padding on phones. Scope all styling to `account-*` classes so navigation from the split login page cannot change its layout. Preserve the existing shadcn Input/Button, request handlers, validation, duplicate-submit protection, token handling, and accessible error/status roles. Success and expired-link messages remain inside the card.

# Connections assistant cluster

Files: `components/connections/assistant-cluster.tsx`, `app/admin/connections.css`. Added 2026-11-29.

Use local vendor icons in raised, lightly tilted tiles with terminal badges and faint orbit lines. Keep the illustration to the right of the heading on wide screens, below the copy on phones. It is decorative (`aria-hidden`, no pointer events or focus stops), not connection status. A transform-only float runs once and settles within 4.8 seconds; reduced-motion preferences retain the static arrangement. Source attribution is in `public/brand/assistants/SOURCES.md`.

# Premium admin workspace

Files: `app/admin-theme.css`, `components/catalog-list.tsx`, `components/catalog-artwork.tsx`. Updated 2026-11-29.

The shared admin uses a charcoal navigation rail, an inset workspace with 26px outer corners, white panels with 22px corners, subtle neutral shadows and existing cobalt action accents. Selected navigation is raised charcoal with a pale blue icon. Keep existing navigation groups, controls, labels and destinations intact. The mobile navigation retains its current grid.

Catalog cards use uploaded digital covers or the physical product's validated hero image. Draft digital covers load directly in the authenticated browser; never expose private download paths or use images from another product's storage namespace. Missing/broken artwork uses a decorative book/store fallback. Preserve every existing price, status, preview, duplication and edit action. No stock product images or invented product data.

# Store domain settings

Files: `components/domains-view.tsx`, `app/admin/domains.css`. Added 2026-11-26.

Use existing workspace panels, `--line` borders, `--muted` text, and the shared `.button` treatments. Forms use shadcn Input, Select, Button and Checkbox; purchase review uses Dialog and removal uses AlertDialog. Panels have 28px padding (20px on small screens), 24px gaps, 20px headings, and 14px descriptive text. DNS tables scroll within their panel. Domain purchase rehearsal is identified in the panel, review dialog, charged-today amount and completion state.

Purchase review (`components/domain-purchase-dialog.tsx`) uses a centered shadcn Dialog capped at 480px, 24px padding (22px on small screens), and a 22px radius. A pale summary surface groups the domain, tabular registration/renewal prices, and the preview total. Keep the domain prominent, copy at 12–13px, and actions at least 44px high. The dialog scrolls on short viewports; its backdrop sits above the environment banner. Quote errors appear inside the dialog. The optional `overlayClassName` on DialogContent keeps this backdrop treatment scoped to domain review.

In staging payment mode, the dialog shows the quoted test payment amount and continues to Stripe's hosted Checkout. `components/domain-payment-result.tsx` displays verified success, decline, processing, expired and unfinished states above the domain panels. Keep payment status and domain registration status separate. Use the existing panel and button styles, tabular currency, a three-step progress list, and green/red status accents. A disclosure beside search lists success and decline test cards. Production displays search and prices with an explicit purchasing-unavailable notice. Purchase/testing buttons and rehearsal completion messages must not appear there until real registration and payment fulfillment are implemented.

# Delivery page styles

### Payment and download status pages

Files: `app/download-error/page.tsx`, `app/globals.css`
Last updated: 2026-10-18

| Property | Pattern |
| --- | --- |
| Background | `--background: #fff`; light color scheme |
| Primary text | `--foreground: #171717` |
| Body text | `--muted: #565b65`; 17px, line-height 1.75 |
| Heading | 32–44px, weight 650, line-height 1.15 |
| Font | System UI stack |
| Brand and links | `--accent: #2b59ff` |
| Spacing | 24px horizontal padding; 20px paragraph spacing; 48px after studio label |
| Border, radius, shadow | None |
| Hover | Thicker link underline |
| Focus | 2px accent outline, 4px offset |

The download-error page uses `.delivery-page` and `.studio`. Keep its status message static and minimal. The thank-you page has its own presentation below.

### Thank-you page

Files: `app/thank-you/page.tsx`, `app/globals.css`
Last updated: 2026-10-18

| Property | Pattern |
| --- | --- |
| Canvas | Warm white `#fbfbfa`; existing near-black text and muted body copy |
| Typography | System sans with a Georgia italic accent in the main heading; tight tracking |
| Accent | Existing VeilCode blue for the brand, illustration seal, links, and primary action |
| Illustration | Native SVG envelope and letter on a pale blue, flat note; decorative and hidden from assistive technology |
| Border / radius | Light 1px dividers; illustration note 12px corners; existing 8px button |
| Spacing | Open hero spacing; 24px mobile gutters; three next steps with a consistent numbered treatment |
| Motion | Brief opacity/translate entrance; no looping effects; disabled for reduced motion |
| Accessibility | Semantic heading hierarchy, ordered next steps, descriptive links, existing focus outlines |

Keep this page static and independent of payment/provider availability. It explains email delivery without inventing a buyer name, order number, or delivery status. Link lifetime and download count come from the existing token constants. Use the shared Brand component, a working collection link, and the existing support address.

### Storefront, product pages, and studio workspace

Files: `components/store.tsx`, `components/admin-shell.tsx`, `components/product-editor.tsx`, `app/globals.css`
Last updated: 2026-10-18

| Property | Pattern |
| --- | --- |
| Theme | Light, white surfaces, `--surface: #f7f8fc` workspace background |
| Accent | Existing `--accent: #2b59ff`; `--blue-wash: #edf1ff` for supporting surfaces |
| Typography | Existing system sans stack; 44–76px store heading, 33px workspace heading, 12–14px UI text |
| Borders | `--line: #e5e8ef`, 1px; no heavy shadows |
| Shapes | 12px product cards, 10px panels, 8px buttons, 7px inputs |
| Spacing | 24–28px panel padding; explicit mobile collapse at 600px and 850px |
| Interaction | Blue focus outlines, subtle hover changes and pressed-state movement |
| Feedback | Inline form errors, disabled pending buttons, real empty states, loading placeholders |
| Motion | Intensity 2: interaction feedback only; reduced-motion override |

The storefront uses a restrained studio aesthetic (variance 5, density 3). Admin panels prioritize usable forms and order data. Product artwork without an uploaded cover is an intentional fallback marked as a digital toolkit; no fabricated product imagery, reviews, or sales figures. Icons use the existing Lucide dependency. Prices in public pages mirror Stripe prices created by the editor, and checkout revalidates the Stripe price.

### VeilCode Studio branding

Files: `components/store.tsx`, `public/brand/podstore-mark.svg`, `public/brand/podstore-logo.svg`, `app/globals.css`
Last updated: 2026-10-18

| Property | Pattern |
| --- | --- |
| Mark | White P-with-seed mark on `#2B59FF`; rounded square with a quarter-width corner radius |
| Wordmark | Near-black `#171717`; live store name uses existing system sans, weight 650, letter spacing -.03em |
| Spacing | 10px gap between the mark and store name |
| Border / shadow | None |
| Interaction | Existing link focus outline; the logo links to the storefront |
| Accessibility | Decorative mark has empty alt text; the visible store name labels the link |

Use the SVG mark with its original proportions. The same source supplies the SVG favicon, the 16/32/48px ICO, and the Apple touch icon. The shared Brand component covers the storefront, workspace, and login page. Source SVGs and reusable PNG exports are in `public/brand`; regenerate exports with `node scripts/generate-brand-assets.mjs`.

### Product upload selection

Files: `components/product-upload-field.tsx`, `components/product-editor.tsx`, `app/globals.css`
Last updated: 2026-10-18

| Property | Pattern |
| --- | --- |
| Surface | `#fafbff`, blue wash on hover; 8px corners, no shadow |
| Border | 1px dashed empty state, solid blue-tinted border when a file is attached |
| Preview | Contain the full image on white, preserving its proportions |
| Text | 12px filename, 10px type and size, 11px status; wrap long filenames |
| Feedback | Blue check icon and explicit ready/saved state; red inline file errors |
| Actions | Choose a different file, Preview PDF, Clear selection; existing text-link styling |
| Accessibility | Named native file inputs, focus outline, live status, associated errors; clearing returns focus to the chooser |

Selection is local until Save product. Clearing a selection restores the saved attachment. PDF previews use local object URLs; ZIPs show file details. Revoke object URLs when replaced, cleared, or unmounted. Disable selection controls while saving. Saved cover previews use an owner-authenticated, non-cacheable request, including draft products.

The editor verifies saved downloads against Storage before showing the ready-for-delivery checkmark. A saved filename alone is insufficient. Missing objects show an associated inline error; verification outages show neutral, uncertain status. Snapshot FormData before disabling upload controls during save. The same availability helper protects publishing, checkout, and delivery.

PDF/ZIP selection now allows 5 MB; covers retain 3 MB. Keep limits and messages sourced from `lib/upload-limits.ts`. Selected files upload through scoped private Storage URLs during Save product, with explicit uploading/saving labels; the final form contains receipts rather than file bodies.

### Product save notifications

Files: `components/ui/sonner.tsx`, `components/product-editor.tsx`, `app/admin/layout.tsx`
Last updated: 2026-10-18

Use the shadcn Sonner component once in the admin layout, at the top right, with four-second success notifications and a close button. Match existing white background, foreground text, `--line` border, and 10px corners. Use a check icon, a brief title (Product created or Product saved), and supporting copy that accurately distinguishes draft from published status. Keep focus in the editor; notifications must not interrupt typing or require confirmation. Let hover/focus pause dismissal for accessibility. Trigger only after a successful API response, before navigating; the shared layout preserves the notification across that navigation.

### Store payment connections

Files: `components/settings-form.tsx`, `components/payment-settings.tsx`, `app/admin/(workspace)/settings/page.tsx`, `app/admin/settings.css`, `public/brand/stripe/`
Last updated: 2026-11-29

Use the shared white workspace panel with 22px corners inside the Settings blue/lilac gradient canvas (`app/admin/settings.css`). Stripe's payment panel uses a purple gradient header (`#533afd` to `#7965df`), a pale violet lower wash, the official white wordmark on purple, navy text, and a purple connect action. Preserve the wordmark's original color and proportions; provenance lives in `public/brand/stripe/SOURCES.md`. Use 30px panel padding, 18px on phones, 12–13px supporting text, 17px provider headings, and 44px primary actions. Keep green exclusive to the real connected status. Account and environment labels use quiet filled surfaces and 8–9px corners.

Settings fields use existing shadcn Input/Textarea/Button components, light blue-gray surfaces, 10px field corners, 13px labels and 14px input text (16px on phones). A divided footer anchors Save settings. Keep the connect/reconnect action, status refresh, and external Stripe Dashboard link together. Disconnect Stripe is a distinct, muted red outline button below a divider; it opens the existing inline confirmation explaining the checkout pause, with separate confirm and Keep connected actions. Preserve enabled/configured gates and all request handlers. Status/error messages retain `role=status`/`role=alert`; controls disable during requests. Account IDs wrap, and all controls reflow without horizontal overflow. Never show a working connect button until authorization and webhook settings are ready.

### Workspace profile and sign-out confirmation

Files: `components/admin-account-menu.tsx`, `components/admin-shell.tsx`, `components/ui/{avatar,dropdown-menu,alert-dialog}.tsx`, `app/admin-ui.css`
Last updated: 2026-10-18

| Property | Pattern |
| --- | --- |
| Components | Official shadcn Base UI avatar, dropdown menu, alert dialog, and existing button |
| Surfaces | White popovers; `--line` border; soft shadow for elevated overlays |
| Avatar | Circular blue wash, accent initials, 11px/650 text |
| Typography | 14px/600 profile name, 12px email/actions, 10–11px supporting details; 21px dialog heading |
| Spacing | 6px menu inset, 10px action inset; 26px dialog padding; 10px between actions |
| Shape | 8px menu corners, 12px dialog corners, existing 8px buttons |
| Interaction | Muted action hover; blue focus indicators; pending sign-out disables both actions |
| Accessibility | Named avatar trigger; keyboard menu navigation; trapped dialog focus starts at cancel and returns to its trigger |

Profile details come from the authenticated owner, with an email-name fallback when no display name exists. Only name, email, and initials reach the client; the owner role is fixed by the owner-only dashboard. Keep the profile beside Your storefront on desktop and mobile. Both sign-out entry points use the same confirmation component and existing same-origin POST endpoint. Utilities live in the admin stylesheet without Tailwind Preflight, preserving the existing global design. Respect reduced motion for overlays.
