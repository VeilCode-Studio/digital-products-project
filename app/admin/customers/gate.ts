import { notFound, redirect } from "next/navigation";
import { ownerUser } from "@/lib/auth";
import { isPlatformAdmin } from "@/lib/platform-admin";

// Pages render alongside their layout, so each one checks before it loads any customer data.
export async function platformOwnerOnly() {
  const owner = await ownerUser();
  if (!owner) redirect("/admin/login");
  if (!isPlatformAdmin(owner.id)) notFound();
}
