import type { NextConfig } from "next";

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

const nextConfig: NextConfig = {
  // Resized images are kept for a month: store media and product covers get a new address when replaced.
  images: { remotePatterns: storefrontImages(), formats: ["image/avif", "image/webp"], minimumCacheTTL: 2678400 },
  // Files in public/ are otherwise re-checked on every visit.
  async headers() {
    return [
      { source: "/videos/hero/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
      { source: "/brand/:file*", headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }] },
    ];
  },
  // The homepage checks which lifestyle photos exist and the photo route serves them (lib/home-photos.ts),
  // so both ship with the files.
  outputFileTracingIncludes: { "/": ["./public/home/**/*"], "/api/home-photo/**": ["./public/home/**/*"] },
  experimental: {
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

export default nextConfig;
