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
    return new Response(null, {
      status: 302,
      headers: {
        Location: storefrontMediaBase() + path,
        "Cache-Control": publicImage
          ? "public, max-age=300"
          : "private, no-store",
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
