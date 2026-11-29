import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { getStore } from "@/lib/catalog";
import { NavSection } from "@/components/admin-nav";
import { SettingsForm } from "@/components/settings-form";
import { PaymentSettings } from "@/components/payment-settings";
import { connectEnabled, connectConfigured, currentStripeConnection, stripeOnboardingCountry, stripeLivemode } from "@/lib/payment-connections";
import { STORE_ID } from "@/lib/store-config";
import Link from "next/link";
import { SlidersHorizontal } from "lucide-react";
import "../../settings.css";

export const dynamic = "force-dynamic";
export default async function Settings({ searchParams }: { searchParams: Promise<{ payment?: string }> }) {
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const [store, connection, params, businessCountry] = await Promise.all([getStore(storeId), currentStripeConnection(storeId), searchParams, stripeOnboardingCountry(storeId)]);
  const result = ["connected", "restricted", "cancelled", "failed"].includes(params.payment ?? "") ? params.payment : undefined;
  return <><NavSection href="/admin/settings" /><div className="settings-page"><div className="admin-page-heading settings-heading"><div><span className="eyebrow">MAKE YOURSELF AT HOME</span><h1>Store settings</h1><p>A few details that make this space yours.</p></div><span className="settings-heading-icon" aria-hidden="true"><SlidersHorizontal size={26} strokeWidth={1.6} /></span></div>{storeId !== STORE_ID && !store.onboarding_completed_at && <Link href="/admin/setup?step=payments" className="text-link">Continue your store setup ?</Link>}<SettingsForm store={store} /><PaymentSettings businessCountry={businessCountry} legacyAccount={storeId === STORE_ID} enabled={connectEnabled()} configured={connectConfigured()} livemode={stripeLivemode()} connection={connection ? { accountId: connection.external_account_id, status: connection.status, country: connection.country, requirementsCount: connection.requirements.length } : null} result={result} /></div></>;
}
