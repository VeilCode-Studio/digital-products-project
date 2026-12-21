import { googleSignInEnabled } from "@/lib/google-signin";
import { AgreementNote, GoogleButton } from "@/components/google-button";
import { notFound, redirect } from "next/navigation";
import { ownerUser } from "@/lib/auth";
import { AuthShell } from "@/components/auth-shell";
import { AccountForm } from "@/components/account-form";
import { onboardingEnabled } from "@/lib/onboarding-mode";
import Link from 'next/link';
import { PLANS } from "@/lib/billing-plans";
import { parsePlanChoice } from "@/lib/plan-choice";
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
  searchParams,
}: {
  params: Promise<{ screen: string }>;
  searchParams: Promise<{ plan?: string; interval?: string }>;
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
  const google = mode === "signup" && (await googleSignInEnabled());
  const query = await searchParams;
  const choice = mode === "signup" ? parsePlanChoice(query.plan, query.interval) : null;
  return (
    <AuthShell
      eyebrow={
        mode === "signup"
          ? "Your own workspace"
          : mode === "confirm"
            ? "Email verification"
            : "Account recovery"
      }
      title={titles[mode]}
      intro={
        mode === "signup"
          ? "Fourteen days to try it. No card needed to start."
          : mode === "confirm"
            ? "We’re confirming your email before opening your workspace."
            : mode === "recover"
              ? "Enter your workspace email and we’ll send you a link to reset your password."
              : "Choose a strong password to get back to your studio."
      }
    >
      {choice && (
        <p className="account-plan">
          <span>
            <strong>{PLANS[choice.plan].name}</strong> ${PLANS[choice.plan][choice.interval] / 100}/{choice.interval}
          </span>
          <Link href="/pricing">Change</Link>
          <small>Your 14 free days come first. You confirm the plan later in Billing.</small>
        </p>
      )}
      {google && <GoogleButton choice={choice} />}
      <AccountForm mode={mode} choice={choice} />
      {mode === "signup" && (
        <>
          <AgreementNote />
          <p className="account-links">
            <Link href="/pricing">See plans and pricing ↗</Link>
          </p>
        </>
      )}
    </AuthShell>
  );
}
