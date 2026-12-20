import "server-only";
import { STORE_ID } from "./store-config";
import { cjConfigured } from "./cj";
import { cjWallet, type CjWallet } from "./cj-wallet";
import { integrationAlerts, type IntegrationAlert } from "./integration-health";
import { recheckOpenAlerts } from "./integration-checks";

export type SupplierSummary = { configured: boolean; wallet: CjWallet | null; alerts: IntegrationAlert[] };

/**
 * CJ wallet, costs and open alerts for Connections → Accounts. Only PodStore's own workspace pays CJ
 * from its wallet, so every other workspace gets null and no section. The wallet waits at most a few seconds.
 */
export async function supplierSummary(storeId: string, waitMs = 6000): Promise<SupplierSummary | null> {
  if (storeId !== STORE_ID) return null;
  const configured = cjConfigured();
  const wallet = configured
    ? Promise.race([cjWallet(), new Promise<null>((r) => setTimeout(() => r(null), waitMs))]).catch(() => null)
    : Promise.resolve(null);
  const alerts = integrationAlerts().then(recheckOpenAlerts).catch(() => [] as IntegrationAlert[]);
  const [w, a] = await Promise.all([wallet, alerts]);
  return { configured, wallet: w, alerts: a.filter((x) => x.status === "failing" && (x.provider === "cj" || x.provider === "cj_wallet")) };
}
