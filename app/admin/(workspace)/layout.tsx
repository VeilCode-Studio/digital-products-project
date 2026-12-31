import { publicSiteUrl } from "@/lib/site-domains";
import { listDomains } from "@/lib/domains";
import { Suspense } from "react";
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
  const [store, { flags }, billing, apps, stripe, domains] = await Promise.all([
    getStore(storeId),
    platformFeatures(),
    billingConfig().then((config) => config.enabled ? workspaceBilling(storeId) : undefined),
    installedApps(storeId).catch(() => undefined),
    stripeNotice(storeId),
    listDomains(storeId).catch(() => []),
  ]);
  const access = billing !== undefined ? await workspaceAccess(storeId) : null;
  const platformAdmin = isPlatformAdmin(owner.id);
  const expired = access && !access.allowed && !isPlatformAdmin(owner.id) ? (billing?.risk_hold ? ("hold" as const) : billing && billing.status !== "none" ? ("subscription" as const) : ("trial" as const)) : null;
  return (
    <AdminShell
      owner={owner}
      platformAdmin={platformAdmin}
      featureFlags={flags}
      apps={apps}
      planProgress={billing !== undefined && !expired ? planProgress(billing, store.workspace_trial_started_at ?? null) : null}
      sidebarCollapsed={(await cookies()).get(SIDEBAR_COOKIE)?.value === "collapsed"}
      storeName={store.name}
      ownHosts={domains.filter((domain) => domain.status === "active").map((domain) => domain.hostname)}
      storefrontHref={
        flags.storefronts && store.site_published
          ? await publicSiteUrl(storeId)
          : `/shops/${storeId}`
      }
    >
      {platformAdmin && <Suspense fallback={null}><WorkspaceIntegrationAlerts /></Suspense>}
      {stripe && <ConnectStripeBanner status={stripe.status} country={stripe.country} oauthAvailable={oauthAvailable()} />}
      {billing!==undefined&&!hasSellingAccess(billing)&&<div className="workspace-billing-notice"><span>Your workspace has a 14-day trial. Choose a subscription to continue afterwards. Your login and saved work stay available.</span><Link href="/admin/billing">Plans & billing ↗</Link></div>}
      {expired && <SubscriptionExpiredDialog kind={expired} storeId={storeId} />}
      <WorkspaceAccessBoundary allowed={access ? access.allowed : true}>{children}</WorkspaceAccessBoundary>
    </AdminShell>
  );
}

async function WorkspaceIntegrationAlerts() {
  const alerts = await integrationAlerts().then(recheckOpenAlerts).catch(() => []);
  return alerts.filter((alert) => alert.status === "failing").map((alert) =>
    <IntegrationAlertBanner key={alert.provider} alert={alert} />);
}
