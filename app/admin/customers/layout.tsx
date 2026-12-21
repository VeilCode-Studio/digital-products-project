import { notFound, redirect } from "next/navigation";
import { ownerUser } from "@/lib/auth";
import { isPlatformAdmin } from "@/lib/platform-admin";
import { platformFeatures } from "@/lib/platform-features";
import { AdminShell } from "@/components/admin-shell";
import "./customers.css";

export const metadata = { title: "Customers", robots: { index: false, follow: false } };

export default async function CustomersLayout({ children }: { children: React.ReactNode }) {
  const owner = await ownerUser();
  if (!owner) redirect("/admin/login");
  if (!isPlatformAdmin(owner.id)) notFound();
  const { flags } = await platformFeatures();
  return <AdminShell owner={owner} platformAdmin featureFlags={flags}>{children}</AdminShell>;
}
