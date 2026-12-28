import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { markSetUp, merchantSetup } from "@/lib/merchant-setup";
import { SetupGuide } from "@/components/setup-guide";
import { NavSection } from "@/components/admin-nav";
import { suggestedStripeCountry } from "@/lib/stripe-countries";
import { STORE_ID } from "@/lib/store-config";
import { headers } from "next/headers";
import { after } from "next/server";
import { recordSignupEvent } from "@/lib/signup-events";
import "../../settings.css";
import "../../setup.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Setup guide" };
/** Links from before the guide became the one checklist. */
const OLD_STEPS: Record<string, string> = { profile: "details", shipping: "details", design: "product", billing: "plan", launch: "publish" };
export default async function SetupPage({ searchParams }: { searchParams: Promise<{ step?: string; store?: string }> }) {
  const owner = await ownerPage(), { storeId } = await workspaceForUser(owner.id);
  const [setup, params] = await Promise.all([merchantSetup(storeId), searchParams]);
  // The last step of the signup funnel: a new merchant has reached their dashboard.
  if (!setup.finished) after(() => recordSignupEvent("dashboard", { userId: owner.id }));
  if (setup.ready && !setup.store.onboarding_completed_at) after(() => markSetUp(storeId));
  // Stripe's business country is preselected from where the visitor is, so connecting takes one click.
  const suggestedCountry = suggestedStripeCountry((await headers()).get("x-vercel-ip-country"));
  return <><NavSection href="/admin/setup" /><SetupGuide setup={{ ...setup, payments: { ...setup.payments, suggestedCountry } }} initialStore={setup.lists.some((list) => list.id === params.store) ? params.store : undefined} initialStep={params.step ? OLD_STEPS[params.step] ?? params.step : undefined} oldTicks={storeId === STORE_ID} /></>;
}
