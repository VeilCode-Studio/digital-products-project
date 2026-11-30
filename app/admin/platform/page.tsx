import { redirect, notFound } from "next/navigation";
import { ownerUser } from "@/lib/auth";
import { isPlatformAdmin, platformControlData } from "@/lib/platform-admin";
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
  const data = await platformControlData();
  return (
    <AdminShell owner={owner} platformAdmin featureFlags={data.flags}>
      <PlatformControls initial={data} />
    </AdminShell>
  );
}
