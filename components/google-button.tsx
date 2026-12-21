import Link from "next/link";
import { planChoiceQuery, type PlanChoice } from "@/lib/plan-choice";

/** A plain link: the server route sets up the sign-in and sends the browser to Google. */
export function GoogleButton({ choice = null }: { choice?: PlanChoice | null }) {
  return (
    <div className="account-google">
      <a className="button secondary" href={`/api/auth/google${choice ? planChoiceQuery(choice) : ""}`}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path fill="#4285F4" d="M23 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.2a5.3 5.3 0 0 1-2.3 3.5v2.9h3.7c2.2-2 3.4-5 3.4-8.6z" />
          <path fill="#34A853" d="M12 23.5c3.1 0 5.7-1 7.6-2.8L15.9 18c-1 .7-2.3 1.1-3.9 1.1-3 0-5.5-2-6.4-4.7H1.8v3A11.5 11.5 0 0 0 12 23.5z" />
          <path fill="#FBBC05" d="M5.6 14.4a6.9 6.9 0 0 1 0-4.4V7H1.8a11.5 11.5 0 0 0 0 10.4z" />
          <path fill="#EA4335" d="M12 5.3c1.7 0 3.2.6 4.4 1.7l3.3-3.3A11.5 11.5 0 0 0 1.8 7l3.8 3c.9-2.7 3.4-4.7 6.4-4.7z" />
        </svg>
        Continue with Google
      </a>
      <span className="account-or">or</span>
    </div>
  );
}

export function AgreementNote() {
  return (
    <p className="account-agree">
      By creating a workspace you agree to our <Link href="/terms">Terms</Link>, <Link href="/subscription-terms">Subscription terms</Link> and <Link href="/privacy">Privacy policy</Link>.
    </p>
  );
}
