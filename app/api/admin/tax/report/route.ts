import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError } from "@/lib/http";
import { monthParam, reportCsv, taxReport } from "@/lib/tax-report";

export const runtime = "nodejs";

/** Sales tax report as CSV: tax collected by month and place, for the merchant or their accountant to file. */
export async function GET(req: Request) {
  try {
    const { storeId } = await requireWorkspace();
    const params = new URL(req.url).searchParams;
    const from = monthParam(params.get("from")), to = monthParam(params.get("to"));
    if (!from || !to || from > to) throw new HttpError(400, "Choose a start and end month.");
    const csv = reportCsv(await taxReport(storeId, from, to));
    return new Response(csv, { headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="sales-tax-${from}-to-${to}.csv"`,
      "Cache-Control": "no-store",
    } });
  } catch (error) { return apiError(error); }
}
