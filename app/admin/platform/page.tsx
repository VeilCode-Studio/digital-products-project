import { redirect, notFound } from "next/navigation";
import { ownerUser } from "@/lib/auth";
import { isPlatformAdmin, platformControlData } from "@/lib/platform-admin";
import { listPartners } from "@/lib/billing-partners";
import { integrationAlerts } from "@/lib/integration-health";
import { recheckOpenAlerts } from "@/lib/integration-checks";
import { landingTheme } from "@/lib/landing-theme";
import { AdminShell } from "@/components/admin-shell";
import { PlatformControls } from "@/components/platform-controls";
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
  const [data, partners, integrations, theme] = await Promise.all([platformControlData(), listPartners(), integrationAlerts().then(recheckOpenAlerts).catch(() => []), landingTheme().catch(() => "classic" as const)]);
  return (
    <AdminShell owner={owner} platformAdmin featureFlags={data.flags}>
      <PlatformControls initial={data} partners={partners} integrations={integrations} landingTheme={theme} />
    </AdminShell>
  );
}
