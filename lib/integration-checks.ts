import "server-only";
import { cjBalance, cjConfigured } from "./cj";
import { forgetIntegrationHealth, integrationAlerts, isAccessFailure } from "./integration-health";
import { HttpError } from "./http";

/**
 * A cheap call that only works while the account and key do: run by the daily job, so a disabled key is
 * noticed even on a day with no orders, and by "Check now" in Platform controls.
 */
export async function checkCjHealth() {
  if (!cjConfigured()) return { checked: false, ok: false, message: "CJ_API_KEY isn't set in this environment." };
  forgetIntegrationHealth("cj");
  try {
    await cjBalance();
    return { checked: true, ok: true, message: "CJ answered normally." };
  } catch (error) {
    const message = error instanceof HttpError ? error.message : "Couldn't reach CJ.";
    return { checked: true, ok: false, accessProblem: isAccessFailure(error), message };
  }
}

export async function checkIntegrations() {
  const cj = await checkCjHealth();
  return { result: cj, alerts: await integrationAlerts() };
}
