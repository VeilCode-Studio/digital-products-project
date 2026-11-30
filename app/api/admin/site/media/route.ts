import { randomUUID } from "node:crypto";
import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, sameOrigin } from "@/lib/http";
import { getSupabase } from "@/lib/supabase";
import { sniffMedia } from "@/lib/store-media";
export const runtime = "nodejs";
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId } = await requireWorkspace();
    if (Number(req.headers.get("content-length")) > 4300000)
      throw new HttpError(413, "Choose an image smaller than 4 MB.");
    const file = (await req.formData()).get("image");
    if (!(file instanceof File) || file.size > 4 * 1024 * 1024 || !file.size)
      throw new HttpError(400, "Choose an image smaller than 4 MB.");
    const extension = (
      {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp",
        "image/avif": "avif",
      } as const
    )[file.type as "image/jpeg"];
    if (!extension)
      throw new HttpError(400, "Choose a JPG, PNG, WebP or AVIF image.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!sniffMedia(bytes, extension))
      throw new HttpError(400, "That file does not match its image format.");
    const path = `${storeId}/site/${randomUUID()}.${extension}`;
    const saved = await getSupabase()
      .storage.from("storefront")
      .upload(path, bytes, {
        contentType: file.type,
        cacheControl: "31536000",
        upsert: false,
      });
    if (saved.error)
      throw new HttpError(503, "Your image could not be uploaded.");
    return Response.json(
      { path },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return apiError(error);
  }
}
