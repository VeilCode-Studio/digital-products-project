# Assistant access (MCP)

The studio runs its own MCP server at `https://pod.veilcode.studio/api/mcp`. Claude, ChatGPT, Codex and Claude Code all connect to it and get the same tools. Set up and manage connections in the admin under **Connections**.

## Connecting

| Assistant | How it signs in | Steps |
|---|---|---|
| Claude (web, desktop, mobile) | App sign-in (OAuth) | Settings → Connectors → Add custom connector → paste the address → Connect, then approve on the studio's consent page. |
| ChatGPT | App sign-in (OAuth) | Open chatgpt.com/plugins → **+** → **Add custom MCP server**. Name it, choose **Public endpoint**, paste the address, keep OAuth, accept the warning and choose **Create as a plugin**. Approve in the browser, then type `@` in a chat and pick it. (ChatGPT signs its token requests with its published key; the studio checks it against chatgpt.com/oauth/jwks.json.) |
| Claude Code | Personal token | Create a token under Connections, then `claude mcp add --transport http veilcode <address> --header "Authorization: Bearer <token>"`. |
| Codex | Personal token | Create a token, add `[mcp_servers.veilcode]` with `url = "<address>"` and `bearer_token_env_var = "VEILCODE_MCP_TOKEN"` to `~/.codex/config.toml`, and set that variable. |

Staging is behind Vercel's login, so outside assistants can only reach production.

## What each access level allows

- **See the store** (`read`): performance, orders, products, stores, research. Order lists leave out customer names, emails and addresses; `get_order` shows them for one order you ask about.
- **Research products** (`research`): CJ search and costs, Meta ads (UK/EU), and saving or updating ideas on the research board, including research done elsewhere.
- **Build drafts** (`build`): create and edit draft stores and digital products, and add images and files (from a link, a ChatGPT attachment, or uploaded in pieces).

- **Publish & delete stores** (`manage`): publish products and storefronts after readiness checks, unpublish storefronts, delete storefront designs and remove physical product stores with exact name/revision confirmation. This is a separate owner opt-in; existing connections keep their grants.

Assistants cannot charge customers, refund payments or change account credentials. Build permission saves storefront drafts separately from the live design. Every tool call is logged under Connections → Activity, and any connection can be narrowed or switched off there.

Storefront tools: `get_storefront`, `generate_storefront_look`, `preview_storefront`, `create_storefront_draft`, `save_storefront_draft`, `start_storefront_image_upload`, `import_storefront_image`, `publish_product`, `publish_storefront`, `unpublish_storefront`, `delete_storefront`, `delete_product_store`.

`preview_storefront` returns a standard MCP Apps resource (`text/html;profile=mcp-app`, linked with `_meta.ui.resourceUri`). Compatible clients render the actual shared storefront components inside the conversation, with category/page/product navigation, search and phone/desktop views. Checkout is disabled. Unsupported clients retain a text summary and the editor URL. Private draft images use signed URLs lasting ten minutes; refresh renews them. No owner cookie, customer data, downloadable product file or service credential is placed in the widget. Refresh the assistant's tool list after upgrading the server. Grant `manage` in Connections only to assistants the owner wants to publish or delete stores.

## Tools

Read: `get_store_overview`, `get_email_series`, `list_orders`, `get_order`, `list_products`, `get_store`, `get_digital_product`, `list_research_ideas`, `get_research_idea`.
Research: `search_meta_ads`, `search_cj_products`, `get_cj_product_costs`, `save_research_idea`, `update_research_idea`.
Build: `create_store`, `save_store_draft`, `create_digital_product_draft`, `update_digital_product_draft`, `import_file`, `start_file_upload`, `upload_file_part`.

## How it's built

### Merchant apps and reporting

- Printful uses the workspace's installed app and connected account. Browse the catalogue with Research access. With Build access, import PNG or JPEG artwork, generate mockups, and create a standalone or storefront product draft. Printful mockup tasks are tied to the workspace and expire after two hours. Review supplier orders in the dashboard.
- Pinterest supports trend search with Research access and Pin drafting with Build access. Merchants approve, schedule and publish from the dashboard.
- Read access includes app status, ad tracking, variant margins, sales attribution, sales tax reports, gift card balances and abandoned checkouts. Bulk results omit redemption codes, checkout recovery URLs and shopper contact details.

- `lib/mcp/server.ts`: the tools, registered per connection's access, each call logged (`lib/mcp/activity.ts`).
- `lib/mcp/oauth.ts`: OAuth 2.1 with PKCE (S256), dynamic client registration (RFC 7591), metadata (RFC 8414, RFC 9728), rotating refresh tokens with reuse detection, personal tokens. Every secret is stored as a SHA-256 hash.
- `app/oauth/authorize`: the owner's consent page. `app/api/oauth/*`: register, token, revoke, approve.
- `lib/mcp/files.ts`: downloads only from public https addresses (private and internal addresses are refused, redirects are re-checked) and joins uploads sent in pieces.
- Tables: `supabase/migrations/20261113180000_assistant_access.sql`.
