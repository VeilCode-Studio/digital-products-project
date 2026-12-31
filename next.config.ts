import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

// Store images come only from this environment's own public storefront bucket.
function storefrontImages(): NonNullable<NextConfig["images"]>["remotePatterns"] {
  try {
    const url = new URL(process.env.SUPABASE_URL ?? "");
    if (url.protocol !== "https:") return [];
    return [{ protocol: "https", hostname: url.hostname, port: "", pathname: "/storage/v1/object/public/storefront/**", search: "" }];
  } catch {
    return [];
  }
}

// Content Security Policy, in report-only mode first: browsers report what it would block to
// /api/csp-report (visible in the logs) without blocking anything, so Stripe, ad pixels and storefronts
// can be checked before it's enforced.
const CSP_REPORT_ONLY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://js.stripe.com https://analytics.tiktok.com https://connect.facebook.net https://s.pinimg.com https://va.vercel-scripts.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https:",
  "frame-src 'self' https://js.stripe.com https://hooks.stripe.com",
  "form-action 'self' https://checkout.stripe.com",
  "base-uri 'self'",
  "object-src 'none'",
  "report-uri /api/csp-report",
].join("; ");

// Sent with every response. Pages may only be framed by this site itself (the product editor shows its
// store page in a frame); frame protection is enforced now, the rest of the policy is report-only.
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
  { key: "Content-Security-Policy-Report-Only", value: CSP_REPORT_ONLY },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), usb=(), browsing-topics=()" },
];

// Sentry runs on the deployed sites only (lib/monitoring.ts).
const deployment = process.env.DEPLOYMENT_ENV?.trim() ?? "";
const monitored = ["production", "preview"].includes(deployment) ? deployment : "";

const nextConfig: NextConfig = {
  env: { MONITORED_ENV: monitored },
  // Resized images are kept for a month: store media and product covers get a new address when replaced.
  images: { remotePatterns: storefrontImages(), formats: ["image/avif", "image/webp"], minimumCacheTTL: 2678400 },
  // Files in public/ are otherwise re-checked on every visit.
  async headers() {
    return [
      { source: "/:path*", headers: SECURITY_HEADERS },
      { source: "/videos/hero/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
      { source: "/brand/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }] },
    ];
  },
  // The homepage checks which lifestyle photos exist and the photo route serves them (lib/home-photos.ts),
  // so both ship with the files. Complete themes copy their photos from public/themes/ when installed.
  outputFileTracingIncludes: { "/": ["./public/home/**/*"], "/api/home-photo/**": ["./public/home/**/*"], "/api/admin/themes": ["./public/themes/**/*"] },
  experimental: {
    // app/global-not-found.tsx: wrong addresses get a 404 in the store's own design.
    globalNotFound: true,
    agentFeedback: true,
    agentUpgrade: "security",
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// With SENTRY_AUTH_TOKEN set, a build uploads its source maps, so reports show our code instead of the minified files.
const uploads = !!monitored && !!process.env.SENTRY_AUTH_TOKEN;

export default withSentryConfig(nextConfig, {
  org: "veilcode",
  project: "podstore",
  authToken: process.env.SENTRY_AUTH_TOKEN,
  sourcemaps: { disable: !uploads },
  // The browser reports errors only (lib/sentry-browser.ts), so its timing code stays out of the pages.
  bundleSizeOptimizations: { excludeTracing: { client: true, server: false }, excludeDebugStatements: true },
  suppressOnRouterTransitionStartWarning: true,
  silent: true,
  telemetry: false,
});
