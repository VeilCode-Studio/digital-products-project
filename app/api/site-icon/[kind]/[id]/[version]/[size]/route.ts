import { ICON_SIZES, siteIcon, type IconKind, type IconSize } from "@/lib/site-icons";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KINDS: readonly IconKind[] = ["site", "store", "shop"];

// A brand's browser-tab icon (lib/site-icons.ts). A versioned address changes with the icon, so it is cached
// for a year at Vercel's edge and in browsers. "latest" is what a custom domain's /favicon.ico rewrites to
// (proxy.ts); it can't change address, so it is cached for an hour.
export async function GET(_req: Request, ctx: { params: Promise<{ kind: string; id: string; version: string; size: string }> }) {
  const { kind, id, version, size } = await ctx.params;
  // Stripe only takes a picture whose address ends in its file type (lib/checkout-branding.ts).
  const px = Number(size.replace(/\.png$/, ""));
  if (!KINDS.includes(kind as IconKind) || !UUID.test(id) || !(version === "latest" || /^[0-9a-f]{12}$/.test(version)) || !ICON_SIZES.includes(px as IconSize))
    return new Response(null, { status: 404 });
  try {
    const icon = await siteIcon(kind as IconKind, id.toLowerCase(), px as IconSize);
    if (!icon) return new Response(null, { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
    const cache = version === "latest" ? "public, max-age=3600" : "public, max-age=31536000, immutable";
    return new Response(new Uint8Array(icon), {
      headers: {
        "Content-Type": "image/png",
        "Content-Length": String(icon.length),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": cache,
        "CDN-Cache-Control": cache,
      },
    });
  } catch {
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
