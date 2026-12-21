import type { SignupFunnel } from "@/lib/signup-events";

/** New signups over the last 30 days, step by step, for the platform owner. */
export function SignupFunnelCard({ funnel }: { funnel: SignupFunnel | null }) {
  const steps = funnel ? ([
    ["Opened signup", funnel.started],
    ["Sent the form", funnel.submitted],
    ["Verified or used Google", funnel.verified],
    ["Reached dashboard", funnel.dashboard],
  ] as const) : [];
  const started = funnel?.started ?? 0;
  return (
    <section className="signup-funnel" aria-labelledby="signup-funnel-title">
      <header>
        <h2 id="signup-funnel-title">Signups, last 30 days</h2>
        {funnel && <p>{funnel.google} of {funnel.verified} used Google. Google sign-ups skip the form, so they first appear at step three.</p>}
      </header>
      {funnel ? (
        <ol>
          {steps.map(([label, n], index) => (
            <li key={label}>
              <span>{index + 1}. {label}</span>
              <strong>{n}</strong>
              {n > 0 && n <= started && <small>{Math.round((n / started) * 100)}%</small>}
            </li>
          ))}
        </ol>
      ) : <p>Signup numbers are unavailable right now.</p>}
    </section>
  );
}
