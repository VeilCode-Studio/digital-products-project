import * as Sentry from "@sentry/nextjs";
import { monitoring } from "@/lib/monitoring";

Sentry.init({
  ...monitoring,
  // A session ping on every visit tells us nothing the error reports don't.
  integrations: (defaults) => [...defaults.filter((item) => item.name !== "BrowserSession"), Sentry.browserTracingIntegration()],
  // Browser extensions and the ad pixels merchants add: not our code to fix.
  denyUrls: [/^(chrome|moz|safari-web)-extension:/, /connect\.facebook\.net/, /analytics\.tiktok\.com/, /s\.pinimg\.com/],
  ignoreErrors: [/ResizeObserver loop/],
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
