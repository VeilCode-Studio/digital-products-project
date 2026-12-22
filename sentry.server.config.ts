import * as Sentry from "@sentry/nextjs";
import { monitoring } from "@/lib/monitoring";

Sentry.init({
  ...monitoring,
  // The warnings and errors the server already writes, kept next to the request they came from.
  integrations: [Sentry.consoleLoggingIntegration({ levels: ["warn", "error"] })],
  // Stripe, Supabase, Printful and CJ never receive Sentry's headers.
  tracePropagationTargets: [],
  strictTraceContinuation: true,
});
