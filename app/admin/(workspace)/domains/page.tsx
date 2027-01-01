import { featureEnabled } from "@/lib/platform-features";
import { listStorefronts } from "@/lib/storefronts";
import { ownerPage } from "@/lib/auth";
import { workspaceForUser } from "@/lib/workspace";
import { listProducts } from "@/lib/catalog";
import { boughtDomains, listDomains, domainsEnabled } from "@/lib/domains";
import { listSenders, recordsFound, senderAddress, senderReady } from "@/lib/email-senders";
import { domainServiceState } from "@/lib/domain-provider";
import { domainPurchasePreview } from "@/lib/domain-rules";
import { domainTestPaymentsEnabled } from "@/lib/domain-rules";
import {
  domainCheckoutCookie,
  domainTestPayment,
  DOMAIN_REQUEST_ID,
} from "@/lib/domain-checkout";
import { cookies } from "next/headers";
import { DomainPaymentResult } from "@/components/domain-payment-result";
import { HttpError } from "@/lib/http";
import type { DomainTestPayment } from "@/lib/domain-types";
import { adsTracking, channelAlerts } from "@/lib/ads-tracking";
import { DomainsView } from "@/components/domains-view";
import { DomainRegistrationResult } from "@/components/domain-registration-result";
import {
  domainPurchaseContext,
  domainPurchaseMode,
} from "@/lib/domain-purchase-mode";
import {
  domainPurchaseHistory,
  domainPurchaseStatus,
  type DomainPurchaseSummary,
} from "@/lib/domain-purchase-status";
import { ownedDomains } from "@/lib/domain-expiry";
import { domainSales } from "@/lib/domain-sales";
import { NavSection } from "@/components/admin-nav";
import type { DomainRow } from "@/lib/domain-types";
import "../email-tools.css";
import "../../domains.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Domains" };
export default async function DomainsPage({
  searchParams,
}: {
  searchParams: Promise<{
    product?: string;
    purchase?: string;
    renew?: string;
    domain_payment?: string;
    domain_payment_return?: string;
    domain_request?: string;
  }>;
}) {
  const shopping = await featureEnabled("domain_shopping");
  const owner = await ownerPage();
  const { storeId } = await workspaceForUser(owner.id);
  const query = await searchParams;
  const storefronts = await listStorefronts(storeId);
  const paymentTest = domainTestPaymentsEnabled();
  const purchaseMode = domainPurchaseMode();
  let purchase: DomainPurchaseSummary | null = null;
  let purchaseError = "";
  const purchaseId =
    purchaseMode && query.purchase && DOMAIN_REQUEST_ID.test(query.purchase)
      ? query.purchase
      : null;
  if (purchaseId) {
    try {
      purchase = await domainPurchaseStatus(
        purchaseId,
        domainPurchaseContext(owner.id, storeId),
      );
    } catch (error) {
      purchaseError =
        error instanceof HttpError
          ? error.message
          : "Purchase status could not be loaded. Please check again.";
    }
  }
  const cancelRequest =
    query.domain_request && DOMAIN_REQUEST_ID.test(query.domain_request)
      ? query.domain_request
      : null;
  const sessionId = paymentTest
    ? (query.domain_payment ??
      (cancelRequest
        ? (await cookies()).get(domainCheckoutCookie(cancelRequest))?.value
        : null) ??
      null)
    : null;
  let payment: DomainTestPayment | null = null;
  let paymentError = "";
  if (sessionId) {
    try {
      payment = await domainTestPayment(sessionId, owner.id);
    } catch (error) {
      paymentError =
        error instanceof HttpError
          ? error.message
          : "Payment status is unavailable. Check again shortly.";
    }
  }
  const context = purchaseMode ? domainPurchaseContext(owner.id, storeId) : null;
  const [products, service, alerts, selling, purchases, owned] = await Promise.all([
    listProducts(false, undefined, storeId),
    domainServiceState(),
    // What a new address leaves to do elsewhere: Google, Pinterest or Search Console claimed at the old one.
    adsTracking(storeId).then(({ sites }) => channelAlerts(sites), (error: unknown) => {
      console.error("Channels unavailable", error instanceof Error ? error.message.slice(0, 200) : "");
      return [];
    }),
    // Until we know domains can be bought, they aren't offered.
    context ? domainSales().then((s) => s.open, () => false) : false,
    context ? domainPurchaseHistory(context).catch(() => null) : [],
    context ? ownedDomains(context).catch(() => []) : [],
  ]);
  let domains: DomainRow[] = [];
  let unavailable = false;
  try {
    const [added, bought, senders] = await Promise.all([
      listDomains(storeId),
      boughtDomains(storeId),
      listSenders(storeId).catch(() => []),
    ]);
    // Only domains still being set up are looked up, so a connected list loads at once.
    domains = await Promise.all(
      added.map(async (domain) => ({
        ...domain,
        sender: senders.filter((s) => s.domain_id === domain.id && senderReady(s))
          .map((s) => ({ address: senderAddress(s), moving: s.moving?.domain ?? null }))[0] ?? null,
        bought: bought.some(
          (zone) => domain.hostname === zone || domain.hostname.endsWith(`.${zone}`),
        ),
        dns:
          domain.status === "active" ||
          (domain.verification.length > 0 &&
            (await recordsFound(domain.verification)).every(Boolean)),
      })),
    );
  } catch {
    unavailable = true;
  }
  const notice = (
    <>
      {paymentTest &&
        (sessionId || query.domain_payment_return === "cancelled") && (
          <DomainPaymentResult
            key={sessionId ?? "cancelled"}
            initial={payment}
            sessionId={sessionId}
            initialError={paymentError}
            returnedCancelled={query.domain_payment_return === "cancelled"}
          />
        )}
      {purchaseId && (
        <DomainRegistrationResult
          key={purchaseId}
          id={purchaseId}
          initial={purchase}
          initialError={purchaseError}
        />
      )}
      {purchases === null && (
        <p className="domains-error" role="alert">
          Your domain purchases could not be loaded. Reload the page to try
          again.
        </p>
      )}
      {unavailable && (
        <p className="domains-error" role="alert">
          Domain records could not be loaded. Check the database update before
          connecting a domain.
        </p>
      )}
    </>
  );
  const returning = paymentTest && (sessionId || query.domain_payment_return === "cancelled");
  return (
    <>
      <NavSection href="/admin/domains" />
      <DomainsView
        domains={domains}
        products={[
          ...storefronts.map((s) => ({
            id: "storefront:" + s.id,
            name:
              s.site_draft?.name ?? s.site_published?.name ?? "Storefront",
            kind: "site",
            status: s.site_published ? "published" : "draft",
          })),
          ...products
            .filter((p) => !p.storefront_id)
            .map((p) => ({
              id: p.id,
              name: p.name,
              kind: p.kind ?? "digital",
              status: p.status,
            })),
        ]}
        ready={!unavailable && domainsEnabled() && service.ready}
        connectionNotice={service.message}
        alerts={alerts}
        purchasePreview={shopping && domainPurchasePreview()}
        selectedProduct={query.product}
        paymentTest={paymentTest}
        purchaseMode={purchaseMode}
        salesClosed={!!context && !(selling && shopping)}
        owned={owned}
        renewalsClosed={!selling}
        renew={owned.find((d) => d.hostname === query.renew)?.hostname ?? null}
        purchases={purchases ?? []}
        now={new Date().getTime()}
        notice={returning || purchaseId || unavailable || purchases === null ? notice : null}
      />
    </>
  );
}
