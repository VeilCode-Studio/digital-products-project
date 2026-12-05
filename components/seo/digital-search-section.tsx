"use client";
import { useState } from "react";
import { Search } from "lucide-react";
import { SearchChecklist, SearchSettings } from "@/components/seo/search-settings";
import { InstallAppButton } from "@/components/apps-view";
import { APPS, type AppKey } from "@/lib/apps";
import { seoChecks, snippet, type SeoSettings } from "@/lib/seo-settings";

/**
 * A digital product's title and description on Google, and whether it's listed. Sent with the
 * product form as JSON in the "seo" field (lib/product-input.ts). Shared links use the cover.
 */
export function DigitalSearchSection({ step, initial, name, tagline, siteName, url, apps }: {
  step: string;
  initial: SeoSettings | undefined;
  name: string;
  tagline: string;
  /** The storefront's or store's name, which the page's automatic title ends with. */
  siteName: string;
  url: string;
  /** Installed apps; null when unknown (the settings then stay open). */
  apps: readonly AppKey[] | null;
}) {
  const [seo, setSeo] = useState(initial);
  const locked = !!apps && !apps.includes("seo");
  const title = name.trim() || "Untitled product";
  const auto = { title: siteName && siteName !== title ? `${title} | ${siteName}` : title, description: snippet(tagline) };
  const issues = seoChecks([{ label: "This page", where: "search", title: seo?.title || auto.title, description: seo?.description || auto.description, hidden: seo?.hidden }]);
  return (
    <section className="workspace-panel form-panel">
      <div className="form-section-heading">
        <span className="step-number">{step}</span>
        <div>
          <h2>Search & sharing</h2>
          <p>
            {locked
              ? "This page is already search-ready: Google gets a title and description made from the product's name and short description."
              : "Your page already has a title and description made from the product's name and short description. Write your own where you can say it better."}
          </p>
        </div>
      </div>
      {locked ? (
        <div className="builder-app-offer">
          <p>
            <strong>{APPS.seo.name}</strong> is an app. {APPS.seo.tagline}
          </p>
          <InstallAppButton app="seo" />
        </div>
      ) : (
        <>
          <input type="hidden" name="seo" value={seo ? JSON.stringify(seo) : ""} />
          <SearchChecklist issues={issues} />
          <div className="seo-page-list" style={{ marginTop: 18 }}>
            <SearchSettings label="This page" siteName={siteName || title} url={url} auto={auto} value={seo} onChange={setSeo} />
          </div>
          <p className="field-help" style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Search size={13} aria-hidden /> Shared links show the product&apos;s cover.
          </p>
        </>
      )}
    </section>
  );
}
