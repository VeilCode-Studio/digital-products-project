// What the Google Merchant Center app's server and page share. Safe for the browser: no secrets, no server code.

export type MerchantStorefront = {
  id: string; name: string; url: string; published: boolean;
  /** At PodStore's own address rather than a domain of its own. */
  sharedAddress: boolean;
  feedUrl: string;
  account: { id: string; name: string } | null;
  verifyCode: string | null;
  /** Claimed in Merchant Center at the address the storefront has now. */
  claimed: boolean;
  /** The address it was claimed at, when the storefront has since moved. */
  claimedElsewhere: string | null;
  dataSource: { id: string; ours: boolean } | null;
  lastFetchAt: string | null;
};
export type MerchantOverview = {
  configured: boolean;
  connection: { status: "connected" | "reconnect"; lastError: string | null; connectedAt: string; expiresAt: string | null } | null;
  /** Google granted the extra permission that lets PodStore verify a website by itself. */
  autoVerify: boolean;
  storefronts: MerchantStorefront[];
  /** Single-product stores: PodStore has a feed for each, which the merchant adds in Merchant Center themselves. */
  stores: { id: string; name: string; url: string; published: boolean; feedUrl: string }[];
  /** Shows PodStore's one-time registration with Google; only the platform owner ever gets true. */
  platformOwner: boolean;
};
export type MerchantAccount = { id: string; name: string; website: string | null; test: boolean };

/** A step that would change something already in the merchant's account, so it waits for their yes. */
export type MerchantQuestion =
  | { needs: "replace_website"; current: string }
  | { needs: "take_over" }
  | { needs: "adopt"; source: { name: string; title: string } }
  | { needs: "alongside"; sources: string[] };

export type StatusCounts = { approved: number; pending: number; disapproved: number };
export type MerchantIssue = {
  title: string; detail: string; fix: string | null; docs: string | null;
  /** stops: Google won't show it; limits: shown less; note: worth fixing; waiting: only Google's own review or processing. */
  severity: "stops" | "limits" | "note" | "waiting"; options: number;
};
export type MerchantProduct = { id: string | null; name: string; options: number; disapproved: number; pending: number; issues: MerchantIssue[] };
export type MerchantStatus = {
  listings: StatusCounts; ads: StatusCounts | null; total: number; partial: boolean;
  products: MerchantProduct[];
  /** Products with nothing wrong that Google simply hasn't finished checking. */
  waiting: { id: string | null; name: string; options: number }[];
  fetch: { state: "none" | "running" | "failed" | "done"; at: string | null; items: number; problems: { title: string; detail: string; count: number; docs: string | null }[] };
  checkedAt: string;
};

/** The same address however it's written: Google adds a slash, drops capitals and accepts either scheme. */
export const sameWebsite = (a: string | null | undefined, b: string | null | undefined) => {
  const tidy = (value: string) => value.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  return !!a && !!b && tidy(a) === tidy(b);
};

/**
 * Google lists its own unfinished work as problems: "Pending initial review", "Image processing or experiencing
 * delays". Until it finishes there's nothing to fix; a check that failed is a real problem and stays one.
 */
export function waitingOnGoogle(issue: { code?: string; description?: string }): "review" | "processing" | null {
  const text = `${issue.code ?? ""} | ${issue.description ?? ""}`.toLowerCase().replace(/[_-]+/g, " ");
  if (/\b(?:fail(?:ed|ure)?|errors?|unable|can(?:no|')t|couldn't|not processed|invalid)\b/.test(text)) return null;
  if (/\b(?:pending|awaiting|under)\s(?:\w+\s){0,3}review\b|\breview\s(?:is\s)?(?:pending|in progress)\b/.test(text)) return "review";
  if (/\bprocessing\b.*\bdelays?\b|\b(?:is|still|being|currently)\sprocess(?:ing|ed)\b|\bprocessing\s(?:\w+\s){0,2}(?:images?|products?)\b|\b(?:images?|products?)\sprocessing\b|\bpending\s(?:\w+\s){0,3}(?:crawl|processing)\b|\b(?:crawl|processing)\s(?:is\s)?pending\b/.test(text)) return "processing";
  return null;
}

/** What to do in PodStore about a problem Google reports, or null when Google's own words are all there is. */
export function issueFix(issue: { code?: string; attribute?: string; description?: string }): string | null {
  const waiting = waitingOnGoogle(issue);
  if (waiting) return `Nothing to do yet: Google is still ${waiting === "review" ? "reviewing" : "processing"} it.`;
  const text = `${issue.code ?? ""} ${issue.attribute ?? ""} ${issue.description ?? ""}`.toLowerCase().replace(/[_-]+/g, " ");
  const has = (...terms: string[]) => terms.some((term) => text.includes(term));
  if (has("age group")) return "Set the age group under Google product details.";
  if (has("gender")) return "Set who it's for under Google product details.";
  if (has("google product category", "product category")) return "Choose a Google category under Google product details.";
  if (has("size")  && !has("image", "photo")) return "Check the size, or add a short label for Google, under Google product details.";
  if (has("color", "colour")) return "Check the colour under Google product details.";
  if (has("image")) return "Check the product's photos: large, no text or logos over them, and one for every option.";
  if (has("landing page", "page not", "url", "link", "crawl")) return "Open the product page and check it loads. If it does, Google usually tries again by itself.";
  if (has("shipping")) return "Set a US shipping price in PodStore, or a shipping policy in Merchant Center.";
  if (has("price")) return "Google saw a different price on the page. Press Fetch now so it reads the latest one.";
  if (has("availability")) return "Google saw different stock on the page. Press Fetch now so it reads the latest.";
  if (has("gtin", "mpn", "identifier", "brand")) return "Check the brand. Products you make yourself don't need a barcode.";
  if (has("title", "description")) return "Edit the product's name or description.";
  if (has("return")) return "Add a return policy in Merchant Center.";
  if (has("policy", "misrepresentation", "prohibited", "restricted")) return "Read Google's policy, fix the product, then ask for a review in Merchant Center.";
  if (has("review")) return "Nothing to do yet: Google is still reviewing it.";
  return null;
}
