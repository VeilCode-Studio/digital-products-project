export const runtime = "nodejs";

/**
 * Collects Content-Security-Policy reports (next.config.ts) into the logs while the policy is
 * report-only. Only the directive and the blocked origin are kept: never full URLs, which can carry
 * tokens or personal details.
 */
export async function POST(req: Request) {
  try {
    const text = (await req.text()).slice(0, 8_000);
    const parsed = JSON.parse(text) as unknown;
    const reports = (Array.isArray(parsed) ? parsed : [parsed]).slice(0, 5);
    for (const entry of reports) {
      const report = (entry as { "csp-report"?: Record<string, unknown>; body?: Record<string, unknown> })?.["csp-report"]
        ?? (entry as { body?: Record<string, unknown> })?.body ?? {};
      const directive = String(report["effective-directive"] ?? report.effectiveDirective ?? report["violated-directive"] ?? "").slice(0, 60);
      const blocked = String(report["blocked-uri"] ?? report.blockedURL ?? "");
      let origin = blocked.slice(0, 20);
      try { origin = new URL(blocked).origin; } catch { /* inline, eval, data: and similar */ }
      if (directive) console.warn("CSP report", directive, origin);
    }
  } catch { /* malformed reports are ignored */ }
  return new Response(null, { status: 204 });
}
