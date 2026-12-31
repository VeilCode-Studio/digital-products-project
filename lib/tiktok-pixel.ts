// The TikTok pixel loader for store pages, shared by the server (which renders it) and the browser
// (which reads the opt-out cookie). See lib/tiktok.ts for the server events.

import { LEGACY_OPT_OUT, PRIVACY_EVENT, visitorCookies } from "./visitor";

export const OPT_OUT_COOKIE = LEGACY_OPT_OUT;

/** Whether a pixel may load: its store's cookie name (lib/visitor.ts), and whether this visitor must be asked first. */
export type PixelGate = { key: string; ask: boolean };

/**
 * Holds a pixel's loader back until this store may use it: never after a no, and where visitors are asked, only once
 * they agree. Nothing is fetched from the ad platform before then.
 */
export function gated(loader: string, gate?: PixelGate) {
  if (!gate || !loader) return loader;
  if (!/^[0-9a-f]{8}$/.test(gate.key)) return "";
  return `(function(){function run(){
${loader}
}
var m=/(?:^|; )${visitorCookies(gate.key).choice}=(yes|no)/.exec(document.cookie),c=m&&m[1];
if(c==="yes"||(!c&&!${gate.ask}))run();
else if(!c)addEventListener("${PRIVACY_EVENT}",function(e){if(e.detail==="yes")run()},{once:true});
})();`;
}

/**
 * The pixel's loader, plus: skip everything when opted out, remember a TikTok click id (ttclid) from
 * the landing URL so checkout can send it with the purchase, and replay events queued before load.
 * The pixel id is validated on the server (letters and digits only) before it reaches this string.
 */
export function pixelLoader(pixelId: string, gate?: PixelGate) {
  return gated(`(function(w,d,t){
if(navigator.globalPrivacyControl===true||/(?:^|; )${OPT_OUT_COOKIE}=1/.test(d.cookie))return;
try{var c=new URLSearchParams(location.search).get("ttclid");if(c&&/^[\\w.~:-]{1,500}$/.test(c))d.cookie="st_ttclid="+encodeURIComponent(c)+"; path=/; max-age=2592000; samesite=lax"+(location.protocol==="https:"?"; secure":"");}catch(e){}
w.TiktokAnalyticsObject=t;var ttq=w[t]=w[t]||[];ttq.methods=["page","track","identify","instances","debug","on","off","once","ready","alias","group","enableCookie","disableCookie","holdConsent","revokeConsent","grantConsent"];ttq.setAndDefer=function(t,e){t[e]=function(){t.push([e].concat(Array.prototype.slice.call(arguments,0)))}};for(var i=0;i<ttq.methods.length;i++)ttq.setAndDefer(ttq,ttq.methods[i]);ttq.instance=function(t){for(var e=ttq._i[t]||[],n=0;n<ttq.methods.length;n++)ttq.setAndDefer(e,ttq.methods[n]);return e};ttq.load=function(e,n){var r="https://analytics.tiktok.com/i18n/pixel/events.js";ttq._i=ttq._i||{};ttq._i[e]=[];ttq._i[e]._u=r;ttq._t=ttq._t||{};ttq._t[e]=+new Date;ttq._o=ttq._o||{};ttq._o[e]=n||{};n=d.createElement("script");n.type="text/javascript";n.async=!0;n.src=r+"?sdkid="+e+"&lib="+t;e=d.getElementsByTagName("script")[0];e.parentNode.insertBefore(n,e)};
ttq.load("${pixelId}");ttq.page();
(w.__stTtqPending||[]).forEach(function(a){ttq.track(a[0],a[1],a[2])});w.__stTtqPending=[];
})(window,document,"ttq");`, gate);
}

/**
 * The Meta (Facebook) pixel's loader, with the same opt-out check and event replay as TikTok's. The
 * pixel itself keeps the click id (fbclid) in its _fbc cookie, which checkout sends with the purchase.
 * The pixel id is validated on the server (digits only) before it reaches this string.
 */
export function metaPixelLoader(pixelId: string, gate?: PixelGate) {
  return gated(`(function(w,d){
if(navigator.globalPrivacyControl===true||/(?:^|; )${OPT_OUT_COOKIE}=1/.test(d.cookie))return;
if(w.fbq)return;var n=w.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!w._fbq)w._fbq=n;n.push=n;n.loaded=!0;n.version="2.0";n.queue=[];
var t=d.createElement("script");t.async=!0;t.src="https://connect.facebook.net/en_US/fbevents.js";var s=d.getElementsByTagName("script")[0];s.parentNode.insertBefore(t,s);
w.fbq("init","${pixelId}");w.fbq("track","PageView");
(w.__stFbqPending||[]).forEach(function(a){w.fbq("track",a[0],a[1],a[2])});w.__stFbqPending=[];
})(window,document);`, gate);
}
