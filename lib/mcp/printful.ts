import "server-only";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { HttpError } from "../http";
import { mockupResult, startMockups } from "../printful";
import { MAX_MOCKUP_COLORS } from "../printful-shared";
import { open, seal } from "../secret-box";
import { storefrontMediaBase } from "../storefront";
import { getSupabase } from "../supabase";
import { downloadFile } from "./files";

const taskPurpose = "mcp-printful-mockup";
const position = z.object({
  width: z.number().positive().max(200),
  height: z.number().positive().max(200),
  top: z.number().min(0).max(200),
  left: z.number().min(0).max(200),
});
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

export async function importPrintfulArtwork(storeId: string, url: string) {
  const { bytes } = await downloadFile(url);
  const image = await sharp(bytes, { limitInputPixels: 64_000_000 }).metadata().catch(() => null);
  if (!image?.width || !image.height || !["png", "jpeg"].includes(image.format ?? ""))
    throw new HttpError(400, "Upload a valid PNG or JPEG print file.");
  const png = image.format === "png";
  const path = `${storeId}/printful/${randomUUID()}.${png ? "png" : "jpg"}`;
  const { error } = await getSupabase().storage.from("storefront").upload(path, bytes, {
    contentType: png ? "image/png" : "image/jpeg",
    upsert: false,
  });
  if (error) throw new HttpError(503, "The artwork couldn't be saved.");
  return { url: storefrontMediaBase() + path, width: image.width, height: image.height };
}

export async function startAssistantMockups(storeId: string, secret: string, input: z.infer<typeof mockupInput>) {
  const { taskId } = await startMockups(storeId, input);
  return { task: seal(JSON.stringify({ ...input, id: taskId, storeId, expires: Date.now() + 7_200_000 }), secret, taskPurpose) };
}

export async function assistantMockupResult(storeId: string, secret: string, task: string) {
  const raw = open(task, secret, taskPurpose);
  if (!raw) throw new HttpError(400, "Invalid Printful mockup task.");
  const data = taskPayload.safeParse(JSON.parse(raw));
  if (!data.success || data.data.storeId !== storeId || data.data.expires <= Date.now())
    throw new HttpError(400, "Use a current Printful mockup task from this workspace.");
  const { id, catalogProductId, technique, placements } = data.data;
  const result = await mockupResult(storeId, id);
  return { ...result, catalogProductId, technique, placements };
}
