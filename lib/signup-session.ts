import "server-only";
import type { User } from "@supabase/supabase-js";
import { getOwnerId } from "./auth";
import { HttpError } from "./http";
import { provisionWorkspace, workspaceForUser } from "./workspace";
import { recordSignupEvent } from "./signup-events";
import { getSupabase } from "./supabase";
import type { PlanChoice } from "./plan-choice";

/** A verified person's workspace, created on their first arrival (which is what counts as a new signup). */
export async function ensureWorkspace(user: User, method: "email" | "google", choice: PlanChoice | null = null) {
  try {
    return await workspaceForUser(user.id);
  } catch (error) {
    if (!(error instanceof HttpError) || error.status !== 403 || user.id === getOwnerId()) throw error;
    const workspace = await provisionWorkspace(user, user.user_metadata?.store_name ?? "My store");
    await recordSignupEvent("verified", { userId: user.id, method });
    // Email signups carry the pick in their account already; Google ones save it here. Losing it is not worth failing sign-in.
    if (choice)
      await getSupabase().auth.admin
        .updateUserById(user.id, { user_metadata: { ...user.user_metadata, chosen_plan: choice.plan, chosen_interval: choice.interval } })
        .catch(() => {});
    return workspace;
  }
}
