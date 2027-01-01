import "server-only";
import * as Sentry from "@sentry/nextjs";
import type { DomainPurchase } from "./domain-purchase.types";

/** The registrar's words, safe to keep: without the buyer's details, keys, email addresses or phone numbers. */
export function cleanProviderMessage(message: unknown, contact: Record<string, unknown> | null = null) {
  if (typeof message !== "string") return null;
  let text = message;
  const secrets = [process.env.DOMAIN_VERCEL_TOKEN, process.env.STRIPE_SECRET_KEY];
  const details = Object.values(contact ?? {}).filter((v): v is string => typeof v === "string" && v.trim().length > 1);
  // Longest first, so a street isn't left half removed by its town.
  for (const value of [...secrets, ...details].filter((v): v is string => !!v).sort((a, b) => b.length - a.length))
    text = text.replace(new RegExp(`(?<!\\w)${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?!\\w)`, "gi"), "[removed]");
  text = text.replace(/\b(vcp|vck|vci|sk|rk|pk|whsec)_\w+/g, "[removed]").replace(/bearer\s+\S+/gi, "[removed]")
    .replace(/[^\s@"'<>]+@[^\s@"'<>]+/g, "[removed]").replace(/\+?\d[\d\s().-]{7,}\d/g, "[removed]").replace(/\s+/g, " ").trim();
  return text ? text.slice(0, 280) : null;
}

/** One line in the logs and one Sentry issue per kind of failure. Never the row itself: it holds the buyer's contact details. */
export function logDomainFailure(step: "registration" | "refund" | "charge" | "notice" | "webhook", row: Pick<DomainPurchase, "id" | "hostname" | "livemode"> | null, code: string, message?: string | null) {
  const facts = { step, purchase: row?.id ?? null, domain: row?.hostname ?? null, live: row?.livemode ?? null, code, message: message ?? null };
  console.error("Domain purchase problem", JSON.stringify(facts));
  Sentry.captureException(new Error(`Domain ${step} problem: ${code}`), { extra: facts, fingerprint: ["domain-purchase", step, code] });
}
