import "server-only";
import { billingConfig, workspaceBilling } from "./billing-access";
import { getSupabase } from "./supabase";
import { hasSellingAccess } from "./billing-plans";
import { HttpError } from "./http";
/** Suspended from the Customers page: closed to shoppers, checkout and assistants, whatever the plan says. */
export async function isSuspended(storeId: string) {
  const { data } = await getSupabase().from("stores").select("suspended_at").eq("id", storeId).maybeSingle();
  return !!data?.suspended_at;
}
export async function workspaceAccess(storeId: string) {
  const [suspended, config] = await Promise.all([isSuspended(storeId), billingConfig()]);
  if (suspended) return { allowed: false, trialEnd: null };
  if (!config.enabled) return { allowed: true, trialEnd: null };
  const [{ data, error }, billing] = await Promise.all([
    getSupabase()
      .from("stores")
      .select("workspace_trial_started_at")
      .eq("id", storeId)
      .single(),
    workspaceBilling(storeId),
  ]);
  if (error || !data)
    throw new HttpError(503, "Workspace access could not be verified.");
  const end = Date.parse(data.workspace_trial_started_at ?? "") + 14 * 86400000;
  return {
    allowed:
      !billing?.risk_hold &&
      (hasSellingAccess(billing) ||
        ((!billing || billing.status === "none") &&
          !billing?.trial_used &&
          end > Date.now())),
    trialEnd: Number.isFinite(end) ? new Date(end).toISOString() : null,
  };
}
export async function requireWorkspaceAccess(storeId: string) {
  if (!(await workspaceAccess(storeId)).allowed)
    throw new HttpError(
      402,
      "Your trial has ended. Choose a plan in Billing to continue. Your login and saved work remain available.",
    );
}
