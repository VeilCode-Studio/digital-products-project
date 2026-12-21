import { NextResponse, type NextRequest } from "next/server";
import { getEnv } from "@/lib/env";
import { googleAuthorization, googleSignInEnabled, PKCE_COOKIE, PLAN_COOKIE } from "@/lib/google-signin";
import { parsePlanChoice } from "@/lib/plan-choice";

export const runtime = "nodejs";
export async function GET(req: NextRequest) {
  const home = getEnv().APP_URL;
  if (!(await googleSignInEnabled())) return NextResponse.redirect(new URL("/admin/login", home));
  const { url, verifier } = googleAuthorization();
  const response = NextResponse.redirect(url);
  const options = { httpOnly: true, secure: home.startsWith("https:"), sameSite: "lax", path: "/api/auth/google", maxAge: 600 } as const;
  response.cookies.set(PKCE_COOKIE, verifier, options);
  const choice = parsePlanChoice(req.nextUrl.searchParams.get("plan"), req.nextUrl.searchParams.get("interval"));
  // Always written, so an earlier abandoned pick cannot attach to this attempt.
  response.cookies.set(PLAN_COOKIE, choice ? `${choice.plan}:${choice.interval}` : "", { ...options, maxAge: choice ? 600 : 0 });
  return response;
}
