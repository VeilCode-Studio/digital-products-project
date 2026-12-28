import type { DomainRow, DomainStage, DomainState } from "./domain-types";

// Where a domain stands, in words, for Domains, the setup guide and Email senders.

export const STAGE_LABELS: Record<DomainStage, string> = {
  connected: "Connected", ready: "Ready to switch", dns: "DNS required", verifying: "Verifying", broken: "Not working", redirect: "Redirects",
};
export const domainStage = (domain: Pick<DomainRow, "status" | "dns"> & Partial<DomainRow>): DomainStage =>
  domain.status === "active" ? (domain.role === "next" ? "ready" : domain.role === "previous" ? "redirect" : "connected")
    : domain.connected_at ? "broken" : domain.dns ? "verifying" : "dns";
/** Nothing is left to do for it. */
export const settled = (stage: DomainStage) => stage === "connected" || stage === "redirect";

/** What is wrong, and what to do about it. */
export function stageAdvice(domain: Pick<DomainRow, "status" | "dns"> & Partial<DomainRow>): { wrong: string; next: string } | null {
  switch (domainStage(domain)) {
    case "dns": return { wrong: "Its DNS records aren't in place yet.", next: "Add them where you manage your domain, then check the connection." };
    case "verifying": return { wrong: "Its records are in place. The secure connection is being set up.", next: "This usually takes a few minutes. Check again shortly." };
    case "ready": return { wrong: "It's verified and secure.", next: "Switch when you're ready." };
    case "broken": return domain.problem === "https"
      ? { wrong: "It stopped opening securely.", next: "Check its DNS records, then check the connection again." }
      : { wrong: "It no longer points at PodStore.", next: "Put its DNS records back, or renew it if it ran out." };
    default: return null;
  }
}

/** One store's address: what it uses now, and one being set up to replace it. */
export function domainState(rows: DomainRow[]): DomainState | null {
  const primary = rows.find((row) => (row.role ?? "primary") === "primary"), next = rows.find((row) => row.role === "next");
  const summary = (row: DomainRow) => ({ hostname: row.hostname, stage: domainStage(row), ...(stageAdvice(row) ?? { wrong: "", next: "" }) });
  return primary || next ? { current: primary ? summary(primary) : null, change: next ? summary(next) : null } : null;
}
