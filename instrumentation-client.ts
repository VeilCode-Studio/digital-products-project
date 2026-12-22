import { loadMonitoring } from "@/lib/report-error";

// Sentry loads once the page is ready, so it never slows a store down. Errors before that are kept and sent then.
if (process.env.MONITORED_ENV) {
  const early: unknown[] = [];
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    loadMonitoring().then(({ capture }) => {
      // From here Sentry listens for itself.
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
      for (const error of early) capture(error, false);
    }).catch(() => undefined);
  };
  const keep = (error: unknown) => { if (error && early.length < 10) early.push(error); start(); };
  const onError = (event: ErrorEvent) => keep(event.error);
  const onRejection = (event: PromiseRejectionEvent) => keep(event.reason);
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  const whenIdle = () => (window.requestIdleCallback ? window.requestIdleCallback(start, { timeout: 5000 }) : setTimeout(start, 2000));
  if (document.readyState === "complete") whenIdle();
  else window.addEventListener("load", whenIdle, { once: true });
}
