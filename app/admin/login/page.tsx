import { redirect } from "next/navigation";
import { ownerUser } from "@/lib/auth";
import { AuthShell } from "@/components/auth-shell";
import { LoginForm } from "@/components/login-form";
import Link from "next/link";
import { onboardingEnabled } from "@/lib/onboarding-mode";
import { googleSignInEnabled } from "@/lib/google-signin";
import { GoogleButton } from "@/components/google-button";

export const dynamic = "force-dynamic";
/** Only the studio's own pages may follow a sign-in: the admin, an assistant asking to connect, or a store preview. */
function safeNext(value: string | string[] | undefined) {
  const next = Array.isArray(value) ? value[0] : value;
  return next && /^\/(admin|oauth\/authorize|s\/[a-z0-9-]+|shops\/[0-9a-f-]{36}(?:\/[ps]\/[a-z0-9-]+)?)(?:[/?#]|$)/.test(next) && !next.startsWith("//") && !/[\\\u0000-\u001f]/.test(next) ? next : "/admin";
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const next = safeNext(params.next);
  if (await ownerUser()) redirect(next);
  return (
    <AuthShell
      eyebrow="The space behind your store"
      title="Welcome to your studio."
      intro="Your products, your customers, your next good idea."
    >
      {(await googleSignInEnabled()) && <GoogleButton />}
      <LoginForm next={next} failure={params.google === "failed" ? "Google sign-in did not finish. Please try again." : ""} />
      <p className="account-links">
        <Link href="/auth/recover">Forgot your password?</Link>
        {onboardingEnabled() && <Link href="/auth/signup">Create a workspace</Link>}
      </p>
    </AuthShell>
  );
}
