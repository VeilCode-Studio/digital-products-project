export type DnsRecord = { type: string; name: string; value: string };
export type StoreDomain = {
  storefront_id?: string | null;
  id: string;
  store_id: string;
  product_id: string | null;
  hostname: string;
  status: "pending" | "active";
  verification: DnsRecord[];
  checked_at: string | null;
  created_at: string;
};
/** `dns`: the records are in place, even if HTTPS isn't ready. `bought`: registered through PodStore. */
export type DomainRow = StoreDomain & { dns: boolean; bought: boolean };
export type DomainStage = "connected" | "verifying" | "dns";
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
