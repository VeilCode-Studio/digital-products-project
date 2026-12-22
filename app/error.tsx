"use client";
import { useEffect } from "react";
import * as Sentry from "@sentry/nextjs";

export default function StoreError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  // An error with a digest happened on the server, which has already reported it (instrumentation.ts).
  useEffect(() => { if (!error.digest) Sentry.captureException(error); }, [error]);
  return <main className="delivery-page"><span className="eyebrow">PODSTORE</span><h1>A small pause.</h1><p>We couldn&apos;t load this page. Please try again in a moment.</p><button className="button primary" onClick={reset}>Try again</button></main>;
}
