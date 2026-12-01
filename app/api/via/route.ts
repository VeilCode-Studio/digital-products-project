import { after } from "next/server";
import { apiError, jsonObject } from "@/lib/http";
import { AFFILIATE_COOKIE, AFFILIATE_COOKIE_DAYS, affiliateFromCookie, findActiveAffiliate, normalizeCode, recordAffiliateClick } from "@/lib/affiliates";

export const runtime = "nodejs";

/**
 * A page opened with ?via=<code> (straight from a creator, or after /via/<code>) remembers the creator
 * on this domain, so it also works on a store's own web address. Answers the same for any code.
 */
export async function POST(req: Request) {
  try {
    const body = await jsonObject(req, 500);
    const code = normalizeCode(body.code);
    const affiliate = code ? await findActiveAffiliate(code) : null;
    const response = Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
    if (!affiliate) return response;
    const secure = new URL(req.url).protocol === "https:";
    response.headers.append("Set-Cookie", `${AFFILIATE_COOKIE}=${affiliate.code}; Path=/; Max-Age=${AFFILIATE_COOKIE_DAYS * 86_400}; HttpOnly; SameSite=Lax${secure ? "; Secure" : ""}`);
    // A reload or a second page with the same code isn't a new visit.
    if (affiliateFromCookie(req.headers.get("cookie")) !== affiliate.code) after(() => recordAffiliateClick(affiliate.id));
    return response;
  } catch (error) { return apiError(error); }
}
