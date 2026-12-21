import "server-only";
import type { User } from "@supabase/supabase-js";
import { getOwnerId } from "./auth";
import { HttpError } from "./http";
import { provisionWorkspace, workspaceForUser } from "./workspace";
import { recordSignupEvent } from "./signup-events";

/** A verified person's workspace, created on their first arrival (which is what counts as a new signup). */
export async function ensureWorkspace(user: User, method: "email" | "google") {
  try {
    return await workspaceForUser(user.id);
  } catch (error) {
    if (!(error instanceof HttpError) || error.status !== 403 || user.id === getOwnerId()) throw error;
    const workspace = await provisionWorkspace(user, user.user_metadata?.store_name ?? "My store");
    await recordSignupEvent("verified", { userId: user.id, method });
    return workspace;
  }
}
