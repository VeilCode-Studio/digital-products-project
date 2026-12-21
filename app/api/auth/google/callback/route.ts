import { NextResponse, type NextRequest } from "next/server";
import { authClient, allowedWorkspaceUser } from "@/lib/auth";
import { getEnv } from "@/lib/env";
import { exchangeGoogleCode, googleSignInEnabled, PKCE_COOKIE } from "@/lib/google-signin";
import { ownerSessionCookies } from "@/lib/owner-session";
import { ensureWorkspace } from "@/lib/signup-session";
import { getSupabase } from "@/lib/supabase";

export const runtime = "nodejs";
export async function GET(req: NextRequest) {
  const home = getEnv().APP_URL;
  const back = (path: string) => {
    const response = NextResponse.redirect(new URL(path, home));
    response.cookies.set(PKCE_COOKIE, "", { path: "/api/auth/google", maxAge: 0 });
    return response;
  };
  try {
    const code = req.nextUrl.searchParams.get("code"), verifier = req.cookies.get(PKCE_COOKIE)?.value;
    if (!code || !verifier || !(await googleSignInEnabled())) return back("/admin/login?google=failed");
    const session = await exchangeGoogleCode(code, verifier);
    if (!session) return back("/admin/login?google=failed");
    const { data, error } = await authClient().auth.getUser(session.access_token);
    if (error || !data.user || !allowedWorkspaceUser(data.user)) return back("/admin/login?google=failed");
    const { storeId } = await ensureWorkspace(data.user, "google");
    const store = await getSupabase().from("stores").select("onboarding_completed_at").eq("id", storeId).single();
    const response = back(store.data && !store.data.onboarding_completed_at ? "/admin/setup" : "/admin");
    for (const [name, value, options] of ownerSessionCookies(session)) response.cookies.set(name, value, options);
    return response;
  } catch (error) {
    console.error("Google sign-in failed", error instanceof Error ? error.message.slice(0, 200) : "");
    return back("/admin/login?google=failed");
  }
}
