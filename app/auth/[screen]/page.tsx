import { notFound } from "next/navigation";
import { Brand } from "@/components/store";
import { AccountForm } from "@/components/account-form";
import { onboardingEnabled } from "@/lib/onboarding-mode";
import { KeyRound } from "lucide-react";
import { Card } from "@/components/ui/card";
import "../account.css";
export const dynamic = "force-dynamic";
export const metadata = { title: "Your workspace", robots: { index: false, follow: false }, referrer: "no-referrer" as const };
const titles = { signup: "Your store starts here.", recover: "Reset your password.", reset: "Choose a new password.", confirm: "Verify your email." };
export default async function AccountPage({ params }: { params: Promise<{ screen: string }> }) {
  const { screen } = await params;
  if (!(screen in titles) || ((screen === "signup" || screen === "confirm") && !onboardingEnabled())) notFound();
  const mode = screen as keyof typeof titles;
  if (mode === "recover" || mode === "reset") {
    return <main className="account-page">
      <header className="account-header"><Brand /></header>
      <div className="account-content">
        <Card className="account-card" role="region" aria-labelledby="account-title">
          <span className="account-icon" aria-hidden="true"><KeyRound size={24} strokeWidth={1.7} /></span>
          <div className="account-heading">
            <span className="account-eyebrow">Account recovery</span>
            <h1 id="account-title">{titles[mode]}</h1>
            <p>{mode === "recover" ? "Enter your workspace email and we’ll send you a link to reset your password." : "Choose a strong password to get back to your studio."}</p>
          </div>
          <AccountForm mode={mode} />
        </Card>
      </div>
    </main>;
  }
  return <main className="login-page"><section className="login-panel"><Brand /><div className="login-heading"><h1>{titles[mode]}</h1><p>{mode === "signup" ? "Create your own workspace for products, customers, and payments." : "Manage access to your studio."}</p></div><AccountForm mode={mode} /></section></main>;
}
