import {
  platformControlData,
  updatePlatformFeature,
} from "@/lib/platform-admin";
import { apiError, jsonObject, sameOrigin } from "@/lib/http";
import { revalidatePath } from "next/cache";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    return Response.json(await platformControlData(), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    return apiError(e);
  }
}
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const result = await updatePlatformFeature(await jsonObject(req, 2000));
    revalidatePath("/admin", "layout");
    revalidatePath("/shops/[storeId]", "layout");
    revalidatePath("/preview/storefront/[token]/[[...path]]", "page");
    revalidatePath("/oauth/authorize");
    return Response.json(result, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (e) {
    return apiError(e);
  }
}
