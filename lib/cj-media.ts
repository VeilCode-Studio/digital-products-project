import "server-only";
import { HttpError } from "./http";
import { importStoreMediaBytes } from "./manage-stores";
import { cjConfigured, cjPidFromUrl, cjProductImages } from "./cj";
import { withCjLookups } from "./cj-connections";
import type { StoreMediaFile } from "./store-media";
import { STORE_ID } from "./store-config";
import { getCatalogProduct } from "./catalog";

// Copies a CJ product's photos into a store's media library, so a new store starts with real product
// images. Only CJ's own CDN is fetched, and every file gets the same type and size checks as uploads.

const MAX_BYTES = 10 * 1024 * 1024;
const CJ_HOST = /(^|\.)cjdropshipping\.com$/;

async function download(url: string): Promise<Uint8Array | null> {
  try {
    const response = await fetch(url, { cache: "no-store", redirect: "follow", signal: AbortSignal.timeout(15_000) });
    if (!response.ok || !CJ_HOST.test(new URL(response.url || url).hostname)) return null;
    if (Number(response.headers.get("content-length") ?? 0) > MAX_BYTES) return null;
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.length && bytes.length <= MAX_BYTES ? bytes : null;
  } catch { return null; }
}

/**
 * Imports photos of the CJ product a variant links to: the ones in `raw.images` when given, else its gallery.
 * Any workspace can use it. Returns the files that were saved, and which CJ photo each came from.
 */
export const importCjPhotos = (raw: Record<string, unknown>, max = 10, budgetMs = 45_000, storeId = STORE_ID) =>
  withCjLookups(storeId, () => importPhotos(raw, max, budgetMs, storeId));

async function importPhotos(raw: Record<string, unknown>, max: number, budgetMs: number, storeId: string) {
  if (!cjConfigured()) throw new HttpError(503, "CJ photos can't be imported right now. Upload product photos instead.");
  const productId = typeof raw.productId === "string" ? raw.productId : "";
  const product = await getCatalogProduct(productId, storeId);
  if (!product || product.kind !== "physical") throw new HttpError(404, "This store doesn't exist.");
  const pid = cjPidFromUrl(typeof raw.supplierUrl === "string" ? raw.supplierUrl : null);
  if (!pid) throw new HttpError(400, "Link a variant to a CJ product page first (its supplier link).");
  const started = Date.now();
  const wanted = Array.isArray(raw.images) ? new Set(raw.images.filter((url): url is string => typeof url === "string")) : null;
  // Only photos CJ itself lists for this product are ever fetched.
  const images = (await cjProductImages(pid, wanted ? 300 : max)).filter((url) => !wanted || wanted.has(url)).slice(0, max);
  if (!images.length) throw new HttpError(404, "CJ has no photos for that product.");
  const saved: StoreMediaFile[] = [];
  const sources: Record<string, string> = {};
  let skipped = 0;
  // Copied six at a time, and listed in the order asked for.
  for (let index = 0; index < images.length; index += 6) {
    const group = images.slice(index, index + 6);
    if (Date.now() - started > budgetMs) { skipped += group.length; continue; }
    const files = await Promise.all(group.map(async (image) => {
      const bytes = await download(image);
      if (!bytes) return null;
      try { return await importStoreMediaBytes(productId, bytes, storeId); }
      catch (error) {
        // The product itself is wrong (or gone): stop. A single odd file is just skipped.
        if (error instanceof HttpError && error.status === 404) throw error;
        return null;
      }
    }));
    for (const [i, file] of files.entries()) {
      if (!file) { skipped += 1; continue; }
      saved.push({ path: file.path, kind: file.kind, size: file.size, createdAt: file.createdAt, poster: null });
      sources[group[i]] = file.path;
    }
  }
  if (!saved.length) throw new HttpError(502, "None of CJ's photos for that product could be imported. Try again, or upload them yourself.");
  return { files: saved, skipped, sources };
}
