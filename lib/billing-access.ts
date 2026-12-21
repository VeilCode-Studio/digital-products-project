import "server-only";
import { getSupabase } from "./supabase";
import { getEnv } from "./env";
import { HttpError } from "./http";
import { hasSellingAccess } from "./billing-plans";
export const billingMode = () =>
  /^(sk|rk)_live_/.test(getEnv().STRIPE_SECRET_KEY);
export async function billingConfig() {
  const { data, error } = await getSupabase()
    .from("billing_config")
    .select("*")
    .eq("livemode", billingMode())
    .single();
  if (error || !data)
    throw new HttpError(
      503,
      "Subscription settings are temporarily unavailable.",
    );
  return data;
}
export async function workspaceBilling(storeId: string) {
  const { data, error } = await getSupabase()
    .from("workspace_billing")
    .select("*")
    .eq("store_id", storeId)
    .eq("livemode", billingMode())
    .maybeSingle();
  if (error)
    throw new HttpError(503, "Subscription status could not be verified.");
  return data;
}
async function refuseSuspended(storeId: string) {
  if (await (await import('./workspace-access')).isSuspended(storeId))
    throw new HttpError(403, "This store is unavailable.");
}
export async function requireSellingAccess(storeId: string) {
  await refuseSuspended(storeId);
  if (!(await billingConfig()).enabled) return;
  if (!(await (await import('./workspace-access')).workspaceAccess(storeId)).allowed)
    throw new HttpError(
      402,
      "Selling is paused. The store owner can activate or manage their plan in Billing.",
    );
}
export async function requireGrowAccess(storeId: string) {
  await refuseSuspended(storeId);
  if (!(await billingConfig()).enabled) return;
  const row = await workspaceBilling(storeId);
  const trial=await (await import('./workspace-access')).workspaceAccess(storeId);
  if((!row || row.status==='none')&&trial.allowed)return;
  if (!hasSellingAccess(row) || row?.plan !== "grow")
    throw new HttpError(
      402,
      "Choose Grow in Billing to publish or sell through a branded storefront.",
    );
}
