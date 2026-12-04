import { emailImage } from "@/lib/email-images";

export const runtime = "nodejs";

// A product's photo for emails (lib/email-images.ts): a small JPEG that every inbox can show. The
// address changes with the photo, so it is cached for a year, at Vercel's edge as well as in browsers.
export async function GET(_req: Request, ctx: { params: Promise<{ productId: string; version: string }> }) {
  const { productId, version } = await ctx.params;
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(productId) || !/^[0-9a-f]{12}$/.test(version))
    return new Response(null, { status: 404 });
  try {
    const image = await emailImage(productId);
    if (!image) return new Response(null, { status: 404, headers: { "Cache-Control": "public, max-age=300" } });
    return new Response(new Uint8Array(image), {
      headers: {
        "Content-Type": "image/jpeg",
        "Content-Length": String(image.length),
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=31536000, immutable",
        "CDN-Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
