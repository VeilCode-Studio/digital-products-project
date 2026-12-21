import type { SignupFunnel } from "@/lib/signup-events";

/** New signups over the last 30 days, step by step, for the platform owner. */
export function SignupFunnelCard({ funnel }: { funnel: SignupFunnel | null }) {
  const steps = funnel ? ([
    ["Opened signup", funnel.started],
    ["Sent the form", funnel.submitted],
    ["Verified or used Google", funnel.verified],
    ["Reached dashboard", funnel.dashboard],
  ] as const) : [];
  const top = Math.max(1, ...steps.map(([, n]) => n));
  return (
    <section className="signup-funnel" aria-labelledby="signup-funnel-title">
      <header>
        <h2 id="signup-funnel-title">Signups, last 30 days</h2>
        {funnel && <p>{funnel.google} of {funnel.verified} used Google. Google sign-ups skip the form, so they first appear at step three.</p>}
      </header>
      {funnel ? (
        <ol>
          {steps.map(([label, n]) => (
            <li key={label}>
              <span>{label}</span>
              <i aria-hidden="true"><b style={{ width: `${(n / top) * 100}%` }} /></i>
              <strong>{n}</strong>
            </li>
          ))}
        </ol>
      ) : <p>Signup numbers are unavailable right now.</p>}
    </section>
  );
}
