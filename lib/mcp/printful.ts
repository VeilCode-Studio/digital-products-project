import "server-only";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { HttpError } from "../http";
import { mockupResult } from "../printful";
import { MAX_MOCKUP_COLORS } from "../printful-shared";
import { open } from "../secret-box";
import { storefrontMediaBase } from "../storefront";
import { getSupabase } from "../supabase";
import { downloadFile } from "./files";

const taskPurpose = "mcp-printful-mockup";
const position = z.object({
  width: z.number().positive().max(200).describe("Artwork width in inches."),
  height: z.number().positive().max(200).describe("Artwork height in inches."),
  top: z.number().min(0).max(200).describe("Offset from the top of the print area in inches."),
  left: z.number().min(0).max(200).describe("Offset from the left of the print area in inches."),
}).describe("Physical dimensions and offsets in inches. For a full 12 by 16 inch print area, use width 12, height 16, top 0, left 0.");
const positiveId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
export const mockupInput = z.object({
  catalogProductId: positiveId,
  technique: z.string().min(1).max(40),
  variantIds: z.array(positiveId).min(1).max(MAX_MOCKUP_COLORS),
  placements: z.array(z.object({
    placement: z.string().min(1).max(40),
    url: z.string().max(2048),
    position,
  })).min(1).max(6),
});
const taskPayload = mockupInput.extend({ id: positiveId, storeId: z.string(), expires: z.number() });
export type MockupInput = z.infer<typeof mockupInput>;

export async function importPrintfulArtwork(storeId: string, url: string) {
  const { bytes } = await downloadFile(url);
  const image = await sharp(bytes, { limitInputPixels: 64_000_000 }).metadata().catch(() => null);
  if (!image?.width || !image.height || !["png", "jpeg"].includes(image.format ?? ""))
    throw new HttpError(400, "Upload a valid PNG or JPEG print file.", { error_code: "PRINTFUL_INVALID_ARTWORK" });
  const png = image.format === "png";
  const path = `${storeId}/printful/${randomUUID()}.${png ? "png" : "jpg"}`;
  const { error } = await getSupabase().storage.from("storefront").upload(path, bytes, {
    contentType: png ? "image/png" : "image/jpeg",
    upsert: false,
  });
  if (error) throw new HttpError(503, "The artwork couldn't be saved. Retry the import.", { error_code: "ARTWORK_STORAGE_UNAVAILABLE" });
  return { url: storefrontMediaBase() + path, width: image.width, height: image.height };
}

export async function assistantMockupResult(storeId: string, secret: string, task: string) {
  if (z.string().uuid().safeParse(task).success) {
    return (await import("./printful-jobs")).getPrintfulMockupJob(storeId, task);
  }
  const raw = open(task, secret, taskPurpose);
  if (!raw) throw new HttpError(400, "Invalid Printful mockup task.");
  const data = taskPayload.safeParse(JSON.parse(raw));
  if (!data.success || data.data.storeId !== storeId || data.data.expires <= Date.now())
    throw new HttpError(400, "Use a current Printful mockup task from this workspace.");
  const { id, catalogProductId, technique, placements } = data.data;
  const result = await mockupResult(storeId, id);
  return { ...result, jobId: `legacy:${id}`, catalogProductId, technique, placements };
}
