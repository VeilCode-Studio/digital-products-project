// What an assistant connection may do. Shared by the server (lib/mcp/oauth.ts) and the admin screens.
import type { McpScope } from "../database.types";

export const SCOPES = ["read", "research", "build", "manage"] as const satisfies readonly McpScope[];
export const SCOPE_LABELS: Record<McpScope, { title: string; text: string }> = {
  read: { title: "See the store", text: "Sales, orders, products, stores, research and app status. Customer names and addresses only when asking about one order." },
  research: { title: "Research products", text: "Search suppliers and ads, browse Printful and Pinterest when installed, and save or update research ideas." },
  build: { title: "Build drafts", text: "Create and edit store and product drafts, add files, make Printful mockups and draft Pinterest Pins. Never publishes, refunds or changes settings." },
  manage: { title: "Publish & delete stores", text: "Publish products and storefronts, approve suggested changes to live products, take storefronts offline, and delete product stores after confirming their names. No payments, refunds or account settings." },
};
