// The Pinterest tag's loader for storefront pages, shared by the server (which renders it) and the browser.
// Same consent rule as the TikTok and Meta pixels (lib/tiktok-pixel.ts): nothing loads for a browser that
// sends Global Privacy Control or after the shopper opts out on the store ("Your privacy choices").
import { gated, OPT_OUT_COOKIE, type PixelGate } from "./tiktok-pixel";

/**
 * Pinterest's base code, plus the opt-out check and a replay of events queued before it loaded (the
 * thank-you page's checkout can fire first). The tag id is validated on the server (digits only).
 */
export function pinterestTagLoader(tagId: string, gate?: PixelGate) {
  if (!/^\d{10,16}$/.test(tagId)) return "";
  return gated(`(function(w,d){
if(navigator.globalPrivacyControl===true||/(?:^|; )${OPT_OUT_COOKIE}=1/.test(d.cookie))return;
if(!w.pintrk){w.pintrk=function(){w.pintrk.queue.push(Array.prototype.slice.call(arguments))};var n=w.pintrk;n.queue=[];n.version="3.0";var t=d.createElement("script");t.async=!0;t.src="https://s.pinimg.com/ct/core.js";var r=d.getElementsByTagName("script")[0];r.parentNode.insertBefore(t,r);}
w.pintrk("load","${tagId}");w.pintrk("page");
(w.__stPinPending||[]).forEach(function(a){w.pintrk("track",a[0],a[1])});w.__stPinPending=[];w.__stPinReady=true;
})(window,document);`, gate);
}

/** Pinterest's own event names for the tag (developers.pinterest.com, "Add event codes"). */
export type PinterestTagEvent = "pagevisit" | "addtocart" | "checkout" | "search" | "viewcategory";
export type PinterestLineItem = { product_id: string; product_name?: string; product_price?: number; product_quantity?: number };
