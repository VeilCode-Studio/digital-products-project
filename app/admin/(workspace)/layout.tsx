import { publicSiteUrl } from "@/lib/site-domains";
import { storePath } from "@/lib/storefront-paths";
import { ownerPage } from "@/lib/auth";
import { getStore } from "@/lib/catalog";
import { workspaceForUser } from "@/lib/workspace";
import { AdminShell } from "@/components/admin-shell";
import { isPlatformAdmin } from "@/lib/platform-admin";
import { platformFeatures } from "@/lib/platform-features";
import {billingConfig,workspaceBilling} from '@/lib/billing-access';
import {hasSellingAccess} from '@/lib/billing-plans';
import {workspaceAccess} from "@/lib/workspace-access";
import { installedApps } from "@/lib/workspace-apps";
import {WorkspaceAccessBoundary} from "@/components/workspace-access-boundary";
import Link from 'next/link';
import { cookies, headers } from "next/headers";
import { SubscriptionExpiredDialog } from "@/components/subscription-expired-dialog";
import { ConnectStripeBanner } from "@/components/connect-stripe-banner";
import { connectConfigured, connectEnabled, currentStripeConnection, oauthAvailable, stripeOnboardingCountry } from "@/lib/payment-connections";
import { STORE_ID } from "@/lib/store-config";
import { suggestedStripeCountry } from "@/lib/stripe-countries";
import { SIDEBAR_COOKIE } from "@/components/sidebar-toggle";
import { integrationAlerts } from "@/lib/integration-health";
import { recheckOpenAlerts } from "@/lib/integration-checks";
import { IntegrationAlertBanner } from "@/components/integration-alert-banner";
import { planProgress } from "@/lib/plan-progress";
import '../billing.css';
import '../search.css';

/** What the Connect Stripe banner needs, or null when there's nothing to prompt (connected, original store, or Stripe unavailable). */
async function stripeNotice(storeId: string) {
  if (storeId === STORE_ID || !connectEnabled() || !connectConfigured()) return null;
  try {
    const [connection, saved] = await Promise.all([currentStripeConnection(storeId), stripeOnboardingCountry(storeId)]);
    if (connection?.status === "connected") return null;
    return {
      status: connection ? connection.status : ("none" as const),
      country: saved ?? suggestedStripeCountry((await headers()).get("x-vercel-ip-country")),
    };
  } catch { return null; }
}

/**
 * Every signed-in workspace page shares this frame, so moving between pages only swaps the content
 * area and the sidebar never leaves the screen. Pages still check the owner themselves.
 */
export default async function WorkspaceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const store = await getStore(storeId);
  const { flags } = await platformFeatures();
  const billing = (await billingConfig()).enabled ? await workspaceBilling(storeId) : undefined;
  const apps = await installedApps(storeId).catch(() => undefined);
  const stripe = await stripeNotice(storeId);
  const access = billing !== undefined ? await workspaceAccess(storeId) : null;
  const platformAdmin = isPlatformAdmin(owner.id);
  // Platform-wide keys (CJ) that stopped working: only the platform owner can fix them, so only they see it.
  const failing = platformAdmin ? (await integrationAlerts().then(recheckOpenAlerts).catch(() => [])).filter((a) => a.status === "failing") : [];
  const expired = access && !access.allowed && !isPlatformAdmin(owner.id) ? (billing?.risk_hold ? ("hold" as const) : billing && billing.status !== "none" ? ("subscription" as const) : ("trial" as const)) : null;
  return (
    <AdminShell
      owner={owner}
      platformAdmin={platformAdmin}
      platformWorkspace={storeId === STORE_ID}
      featureFlags={flags}
      apps={apps}
      planProgress={billing !== undefined && !expired ? planProgress(billing, store.workspace_trial_started_at ?? null) : null}
      sidebarCollapsed={(await cookies()).get(SIDEBAR_COOKIE)?.value === "collapsed"}
      storeName={store.name}
      storefrontHref={
        flags.storefronts && store.site_published
          ? await publicSiteUrl(storeId)
          : storePath(storeId) || "/"
      }
    >
      {failing.map((a) => <IntegrationAlertBanner key={a.provider} alert={a} />)}
      {stripe && <ConnectStripeBanner status={stripe.status} country={stripe.country} oauthAvailable={oauthAvailable()} />}
      {billing!==undefined&&!hasSellingAccess(billing)&&<div className="workspace-billing-notice"><span>Your workspace has a 14-day trial. Choose a subscription to continue afterwards. Your login and saved work stay available.</span><Link href="/admin/billing">Plans & billing ↗</Link></div>}
      {expired && <SubscriptionExpiredDialog kind={expired} storeId={storeId} />}
      <WorkspaceAccessBoundary allowed={access ? access.allowed : true}>{children}</WorkspaceAccessBoundary>
    </AdminShell>
  );
}
