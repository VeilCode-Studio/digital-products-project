import { redirect, notFound } from "next/navigation";
import { ownerUser } from "@/lib/auth";
import { isPlatformAdmin, platformControlData } from "@/lib/platform-admin";
import { listPartners } from "@/lib/billing-partners";
import { integrationAlerts } from "@/lib/integration-health";
import { recheckOpenAlerts } from "@/lib/integration-checks";
import { landingTheme } from "@/lib/landing-theme";
import { cjWallet } from "@/lib/cj-wallet";
import { AdminShell } from "@/components/admin-shell";
import { PlatformControls } from "@/components/platform-controls";
import { PlatformChecklist } from "@/components/platform-checklist";
import { platformChecks } from "@/lib/platform-checklist";
import { PausedSenders } from "@/components/paused-senders";
import { pausedSenders } from "@/lib/email-senders";
import "./platform.css";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Platform controls",
  robots: { index: false, follow: false },
};
export default async function PlatformPage() {
  const owner = await ownerUser();
  if (!owner) redirect("/admin/login");
  if (!isPlatformAdmin(owner.id)) notFound();
  // The wallet card waits at most a few seconds for CJ; it can be refreshed from the page.
  const wallet = Promise.race([cjWallet(), new Promise<null>((r) => setTimeout(() => r(null), 6000))]).catch(() => null);
  const [data, partners, integrations, theme, walletData, paused, own] = await Promise.all([platformControlData(), listPartners(), integrationAlerts().then(recheckOpenAlerts).catch(() => []), landingTheme().catch(() => "classic" as const), wallet, pausedSenders().catch(() => []), platformChecks().catch(() => null)]);
  return (
    <AdminShell owner={owner} platformAdmin featureFlags={data.flags}>
      {paused.length > 0 && <PausedSenders senders={paused} />}
      {own && <PlatformChecklist checks={own.checks} />}
      <PlatformControls initial={data} partners={partners} integrations={integrations} landingTheme={theme} wallet={walletData} />
    </AdminShell>
  );
}
