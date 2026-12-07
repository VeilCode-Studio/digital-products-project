import "server-only";
import { randomUUID } from "node:crypto";
import { HttpError } from "./http";
import { getSupabase } from "./supabase";
import { mediaExtension, mediaUploadProblem, sniffMedia, STORE_MEDIA_TYPES } from "./store-media";
import { isSiteVideo } from "./store-site";
import { storefrontMediaBase } from "./storefront";
import { siteImagePaths } from "./storefronts";
import { siteMediaSrc, type StoreSite } from "./store-site";

/** Only call with a published site. Its approved assets can use the optimizer's
 * allowlisted storage origin directly instead of a local API URL with a query. */
export function publicSiteMediaUrls(site: StoreSite): Record<string, string> {
  return Object.fromEntries(siteImagePaths(site).map((path) => [siteMediaSrc(path), storefrontMediaBase() + path]));
}
export async function saveSiteImage(storeId: string, bytes: Uint8Array) {
  const { requireFeature } = await import("./platform-features");
  await requireFeature("storefronts");
  if (!bytes.length || bytes.length > 4 * 1024 * 1024)
    throw new HttpError(400, "Choose an image smaller than 4 MB.");
  const extension = (["jpg", "png", "webp", "avif"] as const).find((e) =>
    sniffMedia(bytes, e),
  );
  if (!extension)
    throw new HttpError(400, "Choose a valid JPG, PNG, WebP or AVIF image.");
  const path = `${storeId}/site/${randomUUID()}.${extension}`;
  const saved = await getSupabase()
    .storage.from("storefront")
    .upload(path, bytes, {
      contentType: extension === "jpg" ? "image/jpeg" : `image/${extension}`,
      cacheControl: "31536000",
      upsert: false,
    });
  if (saved.error)
    throw new HttpError(503, "Your image could not be uploaded.");
  return { path };
}

// Storefront videos (hero, banner and photo-with-text blocks) are too big to pass through the server,
// so the browser uploads them straight to storage with a one-time signed URL, then asks us to check
// the file arrived and really is the video it claims to be.
const VIDEO_TYPES = { mp4: STORE_MEDIA_TYPES.mp4, webm: STORE_MEDIA_TYPES.webm };
export const SITE_VIDEO_MAX_BYTES = STORE_MEDIA_TYPES.mp4.maxBytes;

export async function prepareSiteVideo(storeId: string, raw: Record<string, unknown>) {
  const { requireFeature } = await import("./platform-features");
  await requireFeature("storefronts");
  const filename = typeof raw.filename === "string" ? raw.filename.slice(0, 255) : "";
  const size = typeof raw.size === "number" && Number.isSafeInteger(raw.size) ? raw.size : 0;
  const problem = mediaUploadProblem(filename, size);
  if (problem) throw new HttpError(400, problem);
  const extension = mediaExtension(filename);
  if (extension !== "mp4" && extension !== "webm")
    throw new HttpError(400, "Choose an MP4 or WebM video.");
  const path = `${storeId}/site/${randomUUID()}.${extension}`;
  const { data, error } = await getSupabase().storage.from("storefront").createSignedUploadUrl(path, { upsert: false });
  if (error || !data) throw new HttpError(503, "Could not prepare the upload. Please try again.");
  return { signedUrl: data.signedUrl, path, contentType: VIDEO_TYPES[extension].contentType };
}

/** The first bytes of a stored file, read with a ranged request and a time limit. */
async function firstBytes(url: string, count = 64) {
  const response = await fetch(url, {
    headers: { Range: `bytes=0-${count - 1}` },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  if (!response?.ok) throw new HttpError(503, "Could not check the uploaded video. Please try again.");
  const bytes = new Uint8Array(await response.arrayBuffer());
  return bytes.subarray(0, count);
}

export async function confirmSiteVideo(storeId: string, path: unknown) {
  if (typeof path !== "string" || !isSiteVideo(path) || !path.startsWith(`${storeId}/site/`))
    throw new HttpError(400, "Invalid video.");
  const extension = path.endsWith(".webm") ? "webm" : "mp4";
  const type = VIDEO_TYPES[extension];
  const storage = getSupabase().storage.from("storefront");
  const { data: info, error } = await storage.info(path);
  if (error || !info) throw new HttpError(400, "The upload didn't arrive. Please try again.");
  const reject = async (message: string) => {
    await storage.remove([path]);
    return new HttpError(400, message);
  };
  const size = Number(info.size);
  if (!size || size > type.maxBytes || info.contentType !== type.contentType)
    throw await reject("The upload didn't match the video you chose. Please try again.");
  if (!sniffMedia(await firstBytes(storefrontMediaBase() + path), extension))
    throw await reject(`That file isn't a real ${extension.toUpperCase()} video. Export it again and retry.`);
  return { path };
}
