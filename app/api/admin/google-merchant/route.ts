import { requireWorkspace } from "@/lib/workspace";
import { apiError, HttpError, jsonObject, sameOrigin } from "@/lib/http";
import { requireApp } from "@/lib/workspace-apps";
import { enforceScopedRateLimit } from "@/lib/rate-limit";
import {
  claimWebsite, disconnectGoogleMerchant, fetchNow, googleMerchantOverview, linkAccount, merchantAccounts, merchantStatus,
  platformRegistration, registerPlatform, saveVerifyCode, syncProducts, unlinkAccount,
} from "@/lib/google-merchant";
import { applyGoogleListing, applySuggested, googleListings } from "@/lib/google-listings";

export const runtime = "nodejs";
export const maxDuration = 60;

/** The Google Merchant Center app's dashboard actions (/admin/google-merchant). Everything is this workspace's own. */
export async function POST(req: Request) {
  try {
    sameOrigin(req);
    const { storeId, ownerId } = await requireWorkspace();
    await requireApp(storeId, "google_merchant");
    const body = await jsonObject(req, 64_000);
    await enforceScopedRateLimit("google-merchant", storeId);
    const overview = async () => ({ overview: await googleMerchantOverview(storeId, ownerId) });
    let result: object;
    switch (body.action) {
      case "accounts": result = { accounts: await merchantAccounts(storeId) }; break;
      case "link": await linkAccount(storeId, body); result = await overview(); break;
      case "unlink": await unlinkAccount(storeId, body); result = await overview(); break;
      case "verifyCode": await saveVerifyCode(storeId, body); result = await overview(); break;
      case "claim": { const question = await claimWebsite(storeId, body); result = { question, ...(await overview()) }; break; }
      case "sync": { const outcome = await syncProducts(storeId, body); result = { ...("needs" in outcome ? { question: outcome } : outcome), ...(await overview()) }; break; }
      case "fetch": await fetchNow(storeId, body); result = await overview(); break;
      case "status": result = { status: await merchantStatus(storeId, body) }; break;
      case "disconnect": result = { ...(await disconnectGoogleMerchant(storeId, body)), ...(await overview()) }; break;
      case "listings": result = { listings: await googleListings(storeId) }; break;
      case "apply": result = { ...(await applyGoogleListing(storeId, body)), listings: await googleListings(storeId) }; break;
      case "applySuggested": result = { ...(await applySuggested(storeId, body)), listings: await googleListings(storeId) }; break;
      case "registration": result = await platformRegistration(storeId, ownerId); break;
      case "register": result = await registerPlatform(storeId, ownerId, body); break;
      default: throw new HttpError(400, "Unknown action.");
    }
    return Response.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return apiError(error);
  }
}
