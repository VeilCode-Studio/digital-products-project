import { apiError } from "@/lib/http";
import { exportCustomer } from "@/lib/platform-customers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  try {
    const data = await exportCustomer(new URL(req.url).searchParams.get("id"));
    return new Response(JSON.stringify(data, null, 2), {
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": `attachment; filename="customer-${data.account.id.slice(0, 8)}.json"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return apiError(error);
  }
}
