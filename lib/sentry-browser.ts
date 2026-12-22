import { captureException, init } from "@sentry/nextjs";
import { monitoring } from "@/lib/monitoring";

// Sentry in the browser: errors only. Timing every visit would cost a shopper more than the page itself, and the
// server already times each request. Loaded by lib/report-error.ts, never imported directly.

init({
  ...monitoring,
  tracesSampleRate: undefined,
  // A ping per visit tells us nothing the error reports don't.
  integrations: (defaults) => defaults.filter((item) => item.name !== "BrowserTracing" && item.name !== "BrowserSession"),
  // Browser extensions and the ad pixels merchants add: not our code to fix.
  denyUrls: [/^(chrome|moz|safari-web)-extension:/, /connect\.facebook\.net/, /analytics\.tiktok\.com/, /s\.pinimg\.com/],
  ignoreErrors: [/ResizeObserver loop/],
});

export const capture = (error: unknown, handled: boolean) =>
  captureException(error, { mechanism: { type: handled ? "react.error_boundary" : "auto.browser.early", handled } });
