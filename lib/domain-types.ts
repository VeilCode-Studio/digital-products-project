export type DomainRole = "primary" | "next" | "previous";
export type DnsRecord = { type: string; name: string; value: string };
export type StoreDomain = {
  storefront_id?: string | null;
  id: string;
  store_id: string;
  product_id: string | null;
  hostname: string;
  status: "pending" | "active";
  /** primary: the store's address. next: being set up to replace it. previous: sends shoppers to the current address. */
  role?: DomainRole;
  /** When it first worked: a pending domain with a date has stopped working. */
  connected_at?: string | null;
  /** What the last check found missing. */
  problem?: "records" | "https" | null;
  verification: DnsRecord[];
  checked_at: string | null;
  created_at: string;
};
/** `dns`: the records are in place, even if HTTPS isn't ready. `bought`: registered through PodStore. */
export type DomainRow = StoreDomain & { dns: boolean; bought: boolean; /** The marketing address that sends from it, and the domain that sender is moving to. */ sender?: { address: string; moving: string | null } | null };
/** ready: a replacement that works and waits for the merchant to switch. redirect: an old domain doing its job. broken: it worked before. */
export type DomainStage = "connected" | "verifying" | "dns" | "ready" | "redirect" | "broken";
type DomainSummary = { hostname: string; stage: DomainStage; wrong: string; next: string };
/** `current`: the store's address. `change`: the domain being set up to replace it. */
export type DomainState = { current: DomainSummary | null; change: DomainSummary | null };
/** What changing a store's domain affects. `after`: something only the merchant can do, elsewhere, once they switch. */
export type DomainEffect = { key: string; title: string; detail: string; after?: boolean };
/** What a domain can open: a whole storefront ("storefront:<id>"), or one product's own page or store. */
export type DomainTarget = { id: string; name: string; kind: string; status: string };
export type DomainQuote = {
  /** null means the provider could not verify availability, not that the name is taken. */
  domain: string;
  available: boolean | null;
  years?: number;
  price?: number;
  renewalPrice?: number;
  premium?: boolean;
};

export type DomainTestPayment = {
  id: string;
  domain: string;
  amount: number;
  currency: string;
  status: "pending" | "processing" | "failed" | "paid" | "expired";
  checkoutUrl: string | null;
  failure: string | null;
};
