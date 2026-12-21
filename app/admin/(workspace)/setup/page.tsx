import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { merchantSetup } from "@/lib/merchant-setup";
import { SetupGuide } from "@/components/setup-guide";
import { NavSection } from "@/components/admin-nav";
import type { SetupStepId } from "@/lib/setup-state";
import { suggestedStripeCountry } from "@/lib/stripe-countries";
import { headers } from "next/headers";
import { after } from "next/server";
import { recordSignupEvent } from "@/lib/signup-events";
import "../../settings.css";
import "../../setup.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Set up your store" };
export default async function SetupPage({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  const owner = await ownerPage(), { storeId } = await workspaceForUser(owner.id);
  const [setup, params] = await Promise.all([merchantSetup(storeId), searchParams]);
  // The last step of the signup funnel: a new merchant has reached their dashboard.
  if (!setup.finished) after(() => recordSignupEvent("dashboard", { userId: owner.id }));
  const step = setup.steps.some(s => s.id === params.step) ? params.step as SetupStepId : undefined;
  // Stripe's business country is preselected from where the visitor is, so connecting takes one click.
  const suggestedCountry = suggestedStripeCountry((await headers()).get("x-vercel-ip-country"));
  return <><NavSection href="/admin/setup" /><SetupGuide setup={{ ...setup, payments: { ...setup.payments, suggestedCountry } }} initialStep={step} /></>;
}
