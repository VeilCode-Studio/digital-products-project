import { publishedPhoto } from "@/lib/product-photos";

export const runtime = "nodejs";

// A published product's photo for Google, Pinterest and search engines (lib/product-photos.ts). Kept at
// Vercel's edge for a month, so repeat visits don't read it from storage again.
export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  try {
    const photo = await publishedPhoto((await params).path.join("/"));
    if (!photo) return new Response(null, { status: 404, headers: { "Cache-Control": "public, max-age=60" } });
    const headers = new Headers({
      "Content-Type": photo.headers.get("content-type")!,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=86400",
      "CDN-Cache-Control": "public, max-age=2592000",
    });
    for (const name of ["content-length", "last-modified"]) {
      const value = photo.headers.get(name);
      // A compressed answer's length isn't the length of what is sent on.
      if (value && !(name === "content-length" && photo.headers.has("content-encoding"))) headers.set(name, value);
    }
    return new Response(photo.body, { headers });
  } catch {
    // Crawlers come back later after a 503, and drop the photo after a 404.
    return new Response(null, { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "120" } });
  }
}
