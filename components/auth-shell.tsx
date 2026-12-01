import { Brand } from "@/components/store";
import { Card } from "@/components/ui/card";
import { KeyRound } from "lucide-react";
import "@/app/auth/account.css";

/** The layout every account screen shares: a centred card that fits the window without scrolling. */
export function AuthShell({
  eyebrow,
  title,
  intro,
  wide = false,
  children,
}: {
  eyebrow: string;
  title: string;
  intro: string;
  /** Two columns, for signup when it also asks what kind of store to build. */
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <main className="account-page">
      <header className="account-header">
        <Brand />
      </header>
      <div className="account-content">
        <Card
          className={wide ? "account-card is-wide" : "account-card"}
          role="region"
          aria-labelledby="account-title"
        >
          <div className="account-heading">
            <span className="account-icon" aria-hidden="true">
              <KeyRound size={22} strokeWidth={1.7} />
            </span>
            <span className="account-eyebrow">{eyebrow}</span>
            <h1 id="account-title">{title}</h1>
            <p>{intro}</p>
          </div>
          {children}
        </Card>
      </div>
    </main>
  );
}
