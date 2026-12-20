import type { Metadata } from "next";
import "./globals.css";
import { AffiliateCapture } from "@/components/affiliate-capture";
import { ArrivalCapture } from "@/components/arrival-capture";
import { deploymentLabel } from "@/lib/env";

// Evaluated per deployment: Vercel builds each environment with its own variables.
const environment = deploymentLabel();
const production = environment === "production";
// Link previews and canonical links need absolute URLs; a misconfigured preview falls back to relative ones.
const metadataBase = (() => { try { return new URL(process.env.APP_URL ?? ""); } catch { return undefined; } })();

export const metadata: Metadata = {
  title: { default: "PodStore", template: "%s | PodStore" },
  description: "Practical guides and editable templates for independent creatives. The PodStore collection.",
  // Only production may be indexed; a preview must never compete with the real store.
  robots: production ? { index: true, follow: true } : { index: false, follow: false },
  referrer: "no-referrer",
  metadataBase,
  // PodStore's own icons, set here rather than as app/ icon files: file icons would win over every brand's
  // own icon, which storefronts and single-product stores set in their layouts (lib/site-icons.ts).
  icons: {
    icon: [{ url: "/favicon.ico", sizes: "any" }, { url: "/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/apple-icon.png", sizes: "180x180" }],
  },
  openGraph: { siteName: "PodStore", type: "website", locale: "en_US" },
  twitter: { card: "summary_large_image" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>
    <AffiliateCapture />
    <ArrivalCapture />
    {!production && <div className="environment-banner" role="note">
      <strong>{environment === "development" ? "Development" : environment === "preview" ? "Preview" : "Unconfigured"} environment</strong>
      <span>Test payments only. Not the live store; orders and emails here are not real.</span>
    </div>}
    {children}
  </body></html>;
}
