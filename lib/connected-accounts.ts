import "server-only";
import { STORE_ID } from "./store-config";
import { appInstalled } from "./workspace-apps";
import { connectEnabled, currentStripeConnection } from "./payment-connections";
import { printfulAccount, printfulConfigured } from "./printful";
import { pinterestAccount, pinterestConfigured } from "./pinterest";
import { googleMerchantAccount, googleMerchantConfigured } from "./google-merchant";
import { cjConfigured } from "./cj";
import { cjConnection } from "./cj-connections";
import { metaConfigured } from "./meta-ads";

export type AccountKey = "stripe" | "printful" | "pinterest" | "google_merchant" | "cj" | "meta";
export type AccountState = "connected" | "attention" | "not_connected" | "not_installed" | "built_in";
export type ConnectedAccount = {
  key: AccountKey; name: string; purpose: string; state: AccountState;
  /** One plain line about the account: who it is, what's missing, or why it isn't there. */
  detail: string;
  action: { label: string; href: string } | null;
};

const since = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/**
 * Every outside account PodStore works with for one workspace, with its state read from what's stored.
 * Each app keeps its own detailed settings; this is the one place that lists them all.
 * A failure to read one account shows that account as needing attention, never fails the page.
 */
export async function connectedAccounts(storeId: string): Promise<ConnectedAccount[]> {
  const platform = storeId === STORE_ID;
  const [stripe, printfulApp, pinterestApp, googleApp] = await Promise.all([
    currentStripeConnection(storeId).then((c) => ({ ok: true as const, c }), () => ({ ok: false as const })),
    printfulConfigured() ? appInstalled(storeId, "printful").catch(() => false) : false,
    pinterestConfigured() ? appInstalled(storeId, "pinterest").catch(() => false) : false,
    googleMerchantConfigured() ? appInstalled(storeId, "google_merchant").catch(() => false) : false,
  ]);
  const [printful, pinterest, google] = await Promise.all([
    printfulApp ? printfulAccount(storeId).then((a) => ({ ok: true as const, a }), () => ({ ok: false as const })) : null,
    pinterestApp ? pinterestAccount(storeId).then((a) => ({ ok: true as const, a }), () => ({ ok: false as const })) : null,
    googleApp ? googleMerchantAccount(storeId).then((a) => ({ ok: true as const, a }), () => ({ ok: false as const })) : null,
  ]);
  const accounts: ConnectedAccount[] = [];

  // Stripe: where sales are paid out.
  const payments = { label: "Open payment settings", href: "/admin/settings#payment-heading" };
  if (!stripe.ok) accounts.push({ key: "stripe", name: "Stripe", purpose: "Takes card payments and pays out your sales.", state: "attention", detail: "Your payment connection couldn't be read just now. Reload in a moment.", action: payments });
  else if (stripe.c && stripe.c.status === "connected" && stripe.c.charges_enabled) accounts.push({ key: "stripe", name: "Stripe", purpose: "Takes card payments and pays out your sales.", state: "connected",
    detail: `Account ${stripe.c.external_account_id}${stripe.c.country ? ` · ${stripe.c.country}` : ""}${stripe.c.payouts_enabled ? "" : " · payouts not on yet"}`, action: { label: "Manage", href: payments.href } });
  else if (stripe.c && stripe.c.status !== "disconnected") accounts.push({ key: "stripe", name: "Stripe", purpose: "Takes card payments and pays out your sales.", state: "attention",
    detail: stripe.c.requirements.length ? `Stripe needs ${stripe.c.requirements.length} more detail${stripe.c.requirements.length === 1 ? "" : "s"} before you can take payments.` : "Stripe hasn't switched on payments for this account yet.", action: { label: "Finish setup", href: payments.href } });
  else if (platform) accounts.push({ key: "stripe", name: "Stripe", purpose: "Takes card payments and pays out your sales.", state: "built_in", detail: "Payments use PodStore's own Stripe account.", action: { label: "Open payment settings", href: payments.href } });
  else accounts.push({ key: "stripe", name: "Stripe", purpose: "Takes card payments and pays out your sales.", state: "not_connected",
    detail: connectEnabled() ? "Connect Stripe to take payments. You can link an account you have or create one." : "Payments aren't switched on for workspaces yet.", action: connectEnabled() ? { label: "Connect Stripe", href: payments.href } : null });

  // Printful: print on demand.
  if (printfulConfigured()) {
    const purpose = "Prints and ships your print-on-demand products.";
    if (!printful) accounts.push({ key: "printful", name: "Printful", purpose, state: "not_installed", detail: "Install the Printful app to connect your account.", action: { label: "Install the app", href: "/admin/printful" } });
    else if (!printful.ok) accounts.push({ key: "printful", name: "Printful", purpose, state: "attention", detail: "Your Printful connection couldn't be read just now. Reload in a moment.", action: { label: "Open Printful", href: "/admin/printful" } });
    else if (!printful.a) accounts.push({ key: "printful", name: "Printful", purpose, state: "not_connected", detail: "The app is installed. Connect your Printful account to make products.", action: { label: "Connect Printful", href: "/admin/printful" } });
    else if (printful.a.status === "connected") accounts.push({ key: "printful", name: "Printful", purpose, state: "connected", detail: `${printful.a.storeName} · connected ${since(printful.a.connectedAt)}`, action: { label: "Manage", href: "/admin/printful" } });
    else accounts.push({ key: "printful", name: "Printful", purpose, state: "attention", detail: printful.a.lastError ?? "Printful stopped accepting the connection. Connect again.", action: { label: "Connect again", href: "/admin/printful" } });
  }

  // Pinterest: trends, Pins and shoppable catalogue.
  if (pinterestConfigured()) {
    const purpose = "Trends research, Pins and your shoppable catalogue.";
    if (!pinterest) accounts.push({ key: "pinterest", name: "Pinterest", purpose, state: "not_installed", detail: "Install the Pinterest app to connect your account.", action: { label: "Install the app", href: "/admin/pinterest" } });
    else if (!pinterest.ok) accounts.push({ key: "pinterest", name: "Pinterest", purpose, state: "attention", detail: "Your Pinterest connection couldn't be read just now. Reload in a moment.", action: { label: "Open Pinterest", href: "/admin/pinterest" } });
    else if (!pinterest.a) accounts.push({ key: "pinterest", name: "Pinterest", purpose, state: "not_connected", detail: "The app is installed. The catalogue feed and tag work already; connect for Trends and Pins.", action: { label: "Connect Pinterest", href: "/api/admin/pinterest/connect" } });
    else if (pinterest.a.status === "connected") accounts.push({ key: "pinterest", name: "Pinterest", purpose, state: "connected",
      detail: `@${pinterest.a.username} · ${pinterest.a.accountType === "BUSINESS" ? "business account" : "personal account"} · connected ${since(pinterest.a.connectedAt)}`, action: { label: "Manage", href: "/admin/pinterest" } });
    else accounts.push({ key: "pinterest", name: "Pinterest", purpose, state: "attention", detail: pinterest.a.lastError ?? "Pinterest stopped accepting the connection. Connect again.", action: { label: "Connect again", href: "/api/admin/pinterest/connect" } });
  }

  // Google Merchant Center: product listings on Google.
  if (googleMerchantConfigured()) {
    const base = { key: "google_merchant" as const, name: "Google Merchant Center", purpose: "Lists your products on Google and shows what it approves." };
    const page = "/admin/google-merchant", connect = "/api/integrations/google-merchant/connect";
    if (!google) accounts.push({ ...base, state: "not_installed", detail: "Install the Google Merchant Center app to connect your account.", action: { label: "Install the app", href: page } });
    else if (!google.ok) accounts.push({ ...base, state: "attention", detail: "Your Google connection couldn't be read just now. Reload in a moment.", action: { label: "Open Google Merchant", href: page } });
    else if (!google.a) accounts.push({ ...base, state: "not_connected", detail: "The app is installed. Connect Google to send it your products.", action: { label: "Connect Google", href: connect } });
    else if (google.a.status === "connected") accounts.push({ ...base, state: "connected", detail: `Connected ${since(google.a.connectedAt)}`, action: { label: "Manage", href: page } });
    else accounts.push({ ...base, state: "attention", detail: google.a.lastError ?? "Google's approval has ended.", action: { label: "Reconnect", href: connect } });
  }

  // A merchant's own CJ account pays for their CJ orders; searching and pricing work without one.
  if (!platform) {
    const base = { key: "cj" as const, name: "CJ Dropshipping", purpose: "Finds, prices and ships dropshipped products." };
    const cj = await cjConnection(storeId).then((c) => ({ ok: true as const, c }), () => ({ ok: false as const }));
    if (!cj.ok) accounts.push({ ...base, state: "attention", detail: "Your CJ connection couldn't be read just now. Reload in a moment.", action: null });
    else if (!cj.c) accounts.push({ ...base, state: "not_connected", detail: "Search and prices work already. Connect your account to order from CJ here.", action: { label: "Connect CJ", href: "/admin/connections#cj" } });
    else if (cj.c.status === "connected") accounts.push({ ...base, state: "connected", detail: `Key ending ${cj.c.keyHint} · connected ${since(cj.c.connectedAt)}`, action: { label: "Manage", href: "/admin/connections#cj" } });
    else accounts.push({ ...base, state: "attention", detail: cj.c.lastError ?? "CJ stopped accepting your key.", action: { label: "Connect again", href: "/admin/connections#cj" } });
  }
  // PodStore's own CJ account and Meta access exist only for the platform workspace.
  if (platform) {
    accounts.push({ key: "cj", name: "CJ Dropshipping", purpose: "Supplier costs, stock and fulfilment for dropshipped products.", state: cjConfigured() ? "built_in" : "not_connected",
      detail: cjConfigured() ? "Uses PodStore's CJ account." : "CJ needs its API key set for this environment.", action: cjConfigured() ? { label: "Open fulfilment", href: "/admin/fulfillment" } : null });
    accounts.push({ key: "meta", name: "Meta Ad Library", purpose: "Shows which products are advertising in the UK and EU.", state: metaConfigured() ? "built_in" : "not_connected",
      detail: metaConfigured() ? "Uses PodStore's Meta access." : "Meta needs its access token set for this environment.", action: metaConfigured() ? { label: "Open research", href: "/admin/research?source=meta" } : null });
  }
  return accounts;
}
