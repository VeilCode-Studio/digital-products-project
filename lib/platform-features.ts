import "server-only";
import { getSupabase } from "./supabase";
import { getDeployment, getEnv } from "./env";
import { HttpError } from "./http";
import {
  FEATURE_CACHE_MS,
  PLATFORM_FEATURES,
  type PlatformFeatureKey,
  type PlatformFeatureFlags,
  type PlatformFeatureRow,
} from "./platform-feature-definitions";
type Snapshot = {
  environment: ReturnType<typeof getDeployment>["env"];
  rows: PlatformFeatureRow[];
  flags: PlatformFeatureFlags;
};
const snapshots = new Map<string, { expires: number; value: Snapshot }>();
const pending = new Map<string, Promise<Snapshot>>();
let generation = 0;
export class FeatureDisabledError extends HttpError {
  constructor(public feature: PlatformFeatureKey) {
    super(
      503,
      `${PLATFORM_FEATURES[feature].title} is temporarily turned off by the platform owner.`,
    );
  }
}
export function clearFeatureCache() {
  generation++;
  snapshots.clear();
  pending.clear();
}
export async function platformFeatures(fresh = false): Promise<Snapshot> {
  const environment = getDeployment().env,
    key = `${getEnv().SUPABASE_URL}:${environment}`,
    saved = snapshots.get(key);
  if (!fresh && saved && saved.expires > Date.now()) return saved.value;
  if (!fresh && pending.has(key)) return pending.get(key)!;
  const version = generation;
  const read = async () => {
    const { data, error } = await getSupabase()
      .from("platform_features")
      .select("*")
      .eq("environment", environment);
    if (
      error ||
      !data ||
      Object.keys(PLATFORM_FEATURES).some(
        (k) => !data.some((r) => r.key === k && typeof r.enabled === "boolean"),
      )
    )
      throw new HttpError(
        503,
        "Feature settings are temporarily unavailable. Please try again shortly.",
      );
    const flags = Object.fromEntries(
      data.map((r) => [r.key, r.enabled]),
    ) as PlatformFeatureFlags;
    const value = { environment, rows: data, flags };
    if (version === generation)
      snapshots.set(key, { expires: Date.now() + FEATURE_CACHE_MS, value });
    return value;
  };
  const task = read();
  if (!fresh) pending.set(key, task);
  try {
    return await task;
  } finally {
    if (pending.get(key) === task) pending.delete(key);
  }
}
export async function featureEnabled(key: PlatformFeatureKey) {
  return (await platformFeatures()).flags[key];
}
export async function requireFeature(key: PlatformFeatureKey) {
  if (!(await featureEnabled(key))) throw new FeatureDisabledError(key);
}
export async function requireCatalogFeature(storefrontId: unknown) {
  if (storefrontId) await requireFeature("storefronts");
}
