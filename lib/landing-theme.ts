import "server-only";
import { getSupabase } from "./supabase";
import { getDeployment } from "./env";
import { HttpError } from "./http";
import { requirePlatformAdmin } from "./platform-admin";
import { isLandingTheme, type LandingTheme } from "./landing-theme-options";

const KEY = "landing_theme";
const CACHE_MS = 30_000;
let cached: { at: number; env: string; theme: LandingTheme } | null = null;

/** The landing page theme for this environment. Classic when unset or unreadable, so the page never breaks. */
export async function landingTheme(): Promise<LandingTheme> {
  const env = getDeployment().env;
  if (cached && cached.env === env && Date.now() - cached.at < CACHE_MS) return cached.theme;
  const { data, error } = await getSupabase().from("platform_settings").select("value").eq("environment", env).eq("key", KEY).maybeSingle();
  const theme = !error && isLandingTheme(data?.value) ? data.value : "classic";
  cached = { at: Date.now(), env, theme };
  return theme;
}

/** Platform owner only: choose the landing page theme for this environment. */
export async function setLandingTheme(value: unknown): Promise<LandingTheme> {
  const user = await requirePlatformAdmin();
  if (!isLandingTheme(value)) throw new HttpError(400, "Choose one of the landing page themes.");
  const environment = getDeployment().env;
  const { error } = await getSupabase().from("platform_settings")
    .upsert({ environment, key: KEY, value, updated_at: new Date().toISOString(), updated_by: user.id });
  if (error) throw new HttpError(503, "The landing page theme couldn't be saved. Please try again.");
  cached = { at: Date.now(), env: environment, theme: value };
  return value;
}
