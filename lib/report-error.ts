// Tells Sentry about an error in the browser, loading Sentry only when it's needed (lib/sentry-browser.ts).

export const loadMonitoring = () => import("@/lib/sentry-browser");

/** For an error page: an error with a digest happened on the server, which has already reported it (instrumentation.ts). */
export function reportError(error: Error & { digest?: string }) {
  if (!process.env.MONITORED_ENV || error.digest) return;
  void loadMonitoring().then(({ capture }) => capture(error, true)).catch(() => undefined);
}
