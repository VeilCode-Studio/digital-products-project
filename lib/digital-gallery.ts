export const DIGITAL_GALLERY_LIMIT = 6;

export type DigitalGalleryImage = { path: string; contentType: string };

export function digitalGallery(images: unknown, storeId: string, productId: string): DigitalGalleryImage[] {
  if (!Array.isArray(images)) return [];
  const prefix = `${storeId}/${productId}/covers/`;
  return images.slice(0, DIGITAL_GALLERY_LIMIT).flatMap((entry: unknown) => {
    if (!entry || typeof entry !== "object" || !("path" in entry) || !("contentType" in entry)) return [];
    const { path, contentType } = entry;
    if (typeof path !== "string" || !path.startsWith(prefix) ||
        !/^[a-f0-9-]{36}\.(png|jpg|webp)$/.test(path.slice(prefix.length)) ||
        typeof contentType !== "string" || !["image/png", "image/jpeg", "image/webp"].includes(contentType)) return [];
    return [{ path, contentType }];
  });
}

export function digitalGallerySrc(productId: string, revision: number, index: number, preview = false) {
  const cover = `/api/products/${encodeURIComponent(productId)}/cover/${revision}`;
  return `${cover}/showcase/${index}${preview ? "?preview=1" : ""}`;
}
