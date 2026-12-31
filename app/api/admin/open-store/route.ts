import { NextResponse } from "next/server";
import { listDomains } from "@/lib/domains";
import { getEnv } from "@/lib/env";
import { HttpError } from "@/lib/http";
import { OWN_PARAM, ownVisitLink } from "@/lib/own-visits";
import { requireRecoveryWorkspace } from "@/lib/workspace";

export const runtime = "nodejs";

/**
 * Opens one of the merchant's own store domains from the dashboard, marking this device so their visits there aren't
 * counted (lib/own-visits.ts). Only ever goes to a domain connected to their own workspace.
 */
export async function GET(req: Request) {
  const go = (url: URL) => NextResponse.redirect(url, { status: 307, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  const home = (path: string) => go(new URL(path, getEnv().APP_URL));
  try {
    const { storeId } = await requireRecoveryWorkspace();
    const to = new URL(new URL(req.url).searchParams.get("to") ?? "", getEnv().APP_URL);
    const own = to.protocol === "https:" && !to.port && !to.username
      && (await listDomains(storeId)).some((domain) => domain.status === "active" && domain.hostname === to.hostname);
    if (!own) return home("/admin");
    to.searchParams.set(OWN_PARAM, ownVisitLink(storeId));
    return go(to);
  } catch (error) {
    return home(error instanceof HttpError && error.status === 401 ? "/admin/login" : "/admin");
  }
}
