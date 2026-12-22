"use client";
import { useEffect } from "react";
import * as Sentry from "@sentry/nextjs";
import "./globals.css";

/** Shown when the root layout itself fails, so it brings its own page. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { if (!error.digest) Sentry.captureException(error); }, [error]);
  return <html lang="en"><body><main className="delivery-page"><h1>A small pause.</h1><p>We couldn&apos;t load this page. Please try again in a moment.</p><button className="button primary" onClick={reset}>Try again</button></main></body></html>;
}
