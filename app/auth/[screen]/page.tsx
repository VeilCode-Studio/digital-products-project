import { featureEnabled } from "@/lib/platform-features";
import { notFound, redirect } from "next/navigation";
import { ownerUser } from "@/lib/auth";
import { Brand } from "@/components/store";
import { AccountForm } from "@/components/account-form";
import { onboardingEnabled } from "@/lib/onboarding-mode";
import { KeyRound } from "lucide-react";
import { Card } from "@/components/ui/card";
import Link from 'next/link';
import "../account.css";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Your workspace",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
const titles = {
  signup: "Your store starts here.",
  recover: "Reset your password.",
  reset: "Choose a new password.",
  confirm: "Verify your email.",
};
export default async function AccountPage({
  params,
}: {
  params: Promise<{ screen: string }>;
}) {
  const { screen } = await params;
  if (
    !(screen in titles) ||
    ((screen === "signup" || screen === "confirm") && !onboardingEnabled())
  )
    notFound();
  // A signed-in owner already has a workspace, so account creation is not offered to them.
  if (screen === "signup" && (await ownerUser())) redirect("/admin");
  const mode = screen as keyof typeof titles;
  return (
    <main className="account-page">
      <header className="account-header">
        <Brand />
      </header>
      <div className="account-content">
        <Card
          className="account-card"
          role="region"
          aria-labelledby="account-title"
        >
          <span className="account-icon" aria-hidden="true">
            <KeyRound size={24} strokeWidth={1.7} />
          </span>
          <div className="account-heading">
            <span className="account-eyebrow">
              {mode === "signup"
                ? "Your own workspace"
                : mode === "confirm"
                  ? "Email verification"
                  : "Account recovery"}
            </span>
            <h1 id="account-title">{titles[mode]}</h1>
            <p>
              {mode === "signup"
                ? "Create your account, verify your email, then follow a few steps to set up your store."
                : mode === "confirm"
                  ? "We’re confirming your email before opening your workspace."
                  : mode === "recover"
                    ? "Enter your workspace email and we’ll send you a link to reset your password."
                    : "Choose a strong password to get back to your studio."}
            </p>
          </div>
          <AccountForm
            mode={mode}
            storefrontsEnabled={
              mode === "signup" ? await featureEnabled("storefronts") : true
            }
          />
          {mode==='signup'&&<p className="field-help">Build drafts for free. <Link href="/pricing">See plans and pricing ↗</Link></p>}
        </Card>
      </div>
    </main>
  );
}
