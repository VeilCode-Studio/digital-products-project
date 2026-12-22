"use client";
import { useEffect } from "react";
import { reportError } from "@/lib/report-error";

export default function StoreError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => reportError(error), [error]);
  return <main className="delivery-page"><span className="eyebrow">PODSTORE</span><h1>A small pause.</h1><p>We couldn&apos;t load this page. Please try again in a moment.</p><button className="button primary" onClick={reset}>Try again</button></main>;
}
