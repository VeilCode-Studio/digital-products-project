import { Brand } from "@/components/store";
import "@/app/auth/account.css";

/** The layout every account screen shares: the form on one side, the studio panel on the other. */
export function AuthShell({
  eyebrow,
  title,
  intro,
  children,
}: {
  eyebrow: string;
  title: string;
  intro: string;
  children: React.ReactNode;
}) {
  return (
    <main className="account-page">
      <div className="account-panel">
        <header className="account-header">
          <Brand />
        </header>
        <section className="account-card" aria-labelledby="account-title">
          <div className="account-heading">
            <span className="account-eyebrow">{eyebrow}</span>
            <h1 id="account-title">{title}</h1>
            <p>{intro}</p>
          </div>
          {children}
        </section>
      </div>
      <aside className="account-art" aria-hidden="true">
        <span>PODSTORE / WORKSPACE</span>
        <div>
          <p>
            Make something
            <br />
            worth sharing.
          </p>
          <span>We&apos;ll take care of the handoff.</span>
        </div>
        <span>GOOD SYSTEMS. BETTER WORK.</span>
      </aside>
    </main>
  );
}
