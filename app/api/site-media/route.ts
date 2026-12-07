import { STORE_UUID } from "@/lib/storefront-paths";
import { publishedSiteImage } from "@/lib/storefronts";
import { ownerUser } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { storefrontMediaBase } from "@/lib/storefront";
export const runtime = "nodejs";
export async function GET(req: Request) {
  const path = new URL(req.url).searchParams.get("path"),
    storeId = path?.split("/")[0];
  if (
    !path ||
    !storeId ||
    !STORE_UUID.test(storeId) ||
    !/^[0-9a-f-]{36}\/site\/[0-9a-f-]{36}\.(jpg|png|webp|avif|mp4|webm)$/.test(path)
  )
    return new Response(null, { status: 404 });
  try {
    // Any photo a published storefront shows is public; anything else is the owner's draft.
    const publicImage = await publishedSiteImage(storeId, path);
    if (!publicImage) {
      const owner = await ownerUser();
      if (!owner || (await workspaceForUser(owner.id)).storeId !== storeId)
        return new Response(null, { status: 404 });
    }
    // Return the file itself: Vercel's image optimizer rejects a local image
    // endpoint that redirects to an external storage host.
    const range = req.headers.get("range");
    const upstream = await fetch(storefrontMediaBase() + path, {
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
      ...(range ? { headers: { Range: range } } : {}),
    });
    if (!upstream.ok || !upstream.body) return new Response(null, { status: 404 });
    const headers = new Headers({
      "Cache-Control": publicImage ? "public, max-age=300" : "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    for (const name of ["content-type", "content-length", "content-range", "accept-ranges"])
      if (upstream.headers.has(name)) headers.set(name, upstream.headers.get(name)!);
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch {
    return new Response(null, { status: 404 });
  }
}
