import { NextResponse } from "next/server";
import { getEnv } from "@/lib/env";
import { googleAuthorization, googleSignInEnabled, PKCE_COOKIE } from "@/lib/google-signin";

export const runtime = "nodejs";
export async function GET() {
  const home = getEnv().APP_URL;
  if (!(await googleSignInEnabled())) return NextResponse.redirect(new URL("/admin/login", home));
  const { url, verifier } = googleAuthorization();
  const response = NextResponse.redirect(url);
  response.cookies.set(PKCE_COOKIE, verifier, { httpOnly: true, secure: home.startsWith("https:"), sameSite: "lax", path: "/api/auth/google", maxAge: 600 });
  return response;
}
