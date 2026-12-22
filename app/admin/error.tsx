"use client";
import { useEffect } from "react";
import * as Sentry from "@sentry/nextjs";

export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // An error with a digest happened on the server, which has already reported it (instrumentation.ts).
  useEffect(() => { if (!error.digest) Sentry.captureException(error); }, [error]);
  return <main className="delivery-page"><span className="eyebrow">STUDIO WORKSPACE</span><h1>We couldn&apos;t load your workspace.</h1><p>Please try again. If this is your first setup, confirm the storefront migration and environment variables are in place.</p><button className="button primary" onClick={reset}>Try again</button></main>;
}
