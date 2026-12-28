"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowUpRight, Check, Copy } from "lucide-react";
import type { WebsiteSetup } from "@/lib/ads-tracking";

const WORDS = {
  console: {
    who: "Google", add: "Verify for me", adding: "consoleVerify", paste: "consoleCode", finish: "consoleDone",
    open: "https://search.google.com/search-console/welcome", field: "Google's tag or file name",
  },
  pinterest: {
    who: "Pinterest", add: "Add the tag for me", adding: "pinterestTag", paste: "pinterestCode", finish: "pinterestCheck",
    open: "https://www.pinterest.com/settings/claim", field: "Pinterest's tag",
  },
} as const;

function CopyLine({ text, label }: { text: string; label: string }) {
  return <span className="trk-copy"><code>{text}</code>
    <button type="button" aria-label={`Copy ${label}`} onClick={() => void navigator.clipboard.writeText(text).then(() => toast.success("Copied"), () => toast.error("Select the text and copy it instead."))}><Copy size={14} aria-hidden="true" /></button></span>;
}

/**
 * Connecting a store's website to Search Console or Pinterest. PodStore puts the tag on the store, by itself when it
 * can; the merchant is asked only for what has to happen in their own account.
 */
export function WebsiteSteps({ setup }: { setup: WebsiteSetup }) {
  const words = WORDS[setup.channel], google = setup.channel === "console";
  const router = useRouter(), [pending, start] = useTransition();
  const [busy, setBusy] = useState(""), [error, setError] = useState(""), [code, setCode] = useState(""), [byHand, setByHand] = useState(false);
  const locked = !!busy || pending, page = `${setup.address}/`;

  async function act(action: string, body: Record<string, unknown> = {}) {
    setBusy(action); setError("");
    try {
      const response = await fetch("/api/admin/channels", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, action, place: setup.place }) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "That didn't work. Please try again.");
      toast.success(result.message); setCode(""); setByHand(false);
      start(() => router.refresh());
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Please try again."); }
    finally { setBusy(""); }
  }

  if (setup.done) return google ? <div className="trk-steps">
    <span className="trk-step-label">Your sitemap, for Search Console&apos;s Sitemaps page</span>
    <CopyLine text={`${setup.address}/sitemap.xml`} label="your sitemap's address" />
    <button type="button" className="trk-sec-more" disabled={locked} onClick={() => void act("consoleUndo")}>It&apos;s not in Search Console any more</button>
    {error && <p className="trk-editor-error" role="alert">{error}</p>}
  </div> : null;

  const paste = !setup.tagged || byHand;
  if (!setup.connected && paste && !byHand) return <button type="button" className="trk-sec-more" onClick={() => setByHand(true)}>Rather not connect? Claim your website by hand</button>;
  return <div className="trk-steps">
    {!setup.own && <p className="trk-editor-help">This store uses PodStore&apos;s shared address. <Link href={`/admin/domains?product=${encodeURIComponent(setup.domainFor)}`}>Connect your own domain</Link> first if you can: you&apos;d have to do this again after moving.</p>}
    {paste && setup.auto && !byHand && <div className="trk-editor-actions is-start">
      <button type="button" className="button primary small" disabled={locked} onClick={() => void act(words.adding)}>{busy ? `Asking ${words.who}…` : words.add}</button>
      <button type="button" className="trk-sec-more" disabled={locked} onClick={() => setByHand(true)}>Paste a tag instead</button>
    </div>}
    {paste && (!setup.auto || byHand) && <form className="trk-editor" onSubmit={(event) => { event.preventDefault(); void act(words.paste, { code }); }}>
      <label><span>{words.field}</span>
        <input value={code} onChange={(event) => setCode(event.target.value)} maxLength={400} autoComplete="off" spellCheck={false}
          placeholder={google ? (setup.own ? '<meta name="google-site-verification" …>' : "google1a2b3c4d5e6f7a8b.html") : '<meta name="p:domain_verify" …>'} /></label>
      <p className="trk-editor-help">{google
        ? <>In <a href={words.open} target="_blank" rel="noopener noreferrer">Search Console</a>, enter {page} under <b>URL prefix</b>, then choose {setup.own ? <b>HTML tag</b> : <><b>HTML file</b> and copy the file&apos;s name</>}.</>
        : <>In <a href={words.open} target="_blank" rel="noopener noreferrer">Pinterest&apos;s Claimed accounts</a>, choose to claim a website, then <b>Add HTML tag</b>.</>} It goes on your store straight away.</p>
      <div className="trk-editor-actions">
        {byHand && <button type="button" className="button secondary small" disabled={locked} onClick={() => { setByHand(false); setError(""); }}>Cancel</button>}
        <button type="submit" className="button primary small" disabled={locked || !code.trim()}>{busy ? "Adding…" : "Add tag"}</button>
      </div>
    </form>}
    {!paste && <>
      <ol>
        <li><Check size={14} aria-hidden="true" />{words.who}&apos;s tag is on your store. <button type="button" className="trk-sec-more" onClick={() => setByHand(true)}>Use another</button></li>
        <li><span aria-hidden="true">2</span><div><span>{google
          ? <>Open <a href={words.open} target="_blank" rel="noopener noreferrer">Search Console<ArrowUpRight size={12} aria-hidden="true" /></a>, paste this under <b>URL prefix</b> and press Continue, then Verify if it asks. If Google shows a different tag, add it with <b>Use another</b>.</>
          : <>Open <a href={words.open} target="_blank" rel="noopener noreferrer">Claimed accounts<ArrowUpRight size={12} aria-hidden="true" /></a>, claim this website with <b>Add HTML tag</b> and press Verify.</>}</span>
          <CopyLine text={google ? page : setup.address.replace(/^https?:\/\//, "")} label="your website's address" /></div></li>
        {google && <li><span aria-hidden="true">3</span><div><span>Under <b>Sitemaps</b>, submit:</span><CopyLine text={`${setup.address}/sitemap.xml`} label="your sitemap's address" /></div></li>}
      </ol>
      {setup.connected
        ? <button type="button" className="button primary small trk-sec-link" disabled={locked} onClick={() => void act(words.finish)}>{busy ? "Checking…" : google ? "I've added it" : "Check with Pinterest"}</button>
        : <p className="trk-editor-help">Once your account is connected, PodStore can check the claim with Pinterest.</p>}
    </>}
    {error && <p className="trk-editor-error" role="alert">{error}</p>}
  </div>;
}
