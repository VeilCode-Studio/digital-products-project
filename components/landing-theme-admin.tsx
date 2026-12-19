"use client";
import { useState } from "react";
import { Check, ExternalLink, Palette } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LANDING_THEMES, type LandingTheme } from "@/lib/landing-theme-options";

const KEYS = Object.keys(LANDING_THEMES) as LandingTheme[];

/** Platform controls: choose the public landing page's theme, with a preview of each before saving. */
export function LandingThemeAdmin({ initial }: { initial: LandingTheme }) {
  const [saved, setSaved] = useState(initial), [choice, setChoice] = useState(initial),
    [pending, setPending] = useState(false), [message, setMessage] = useState(""), [error, setError] = useState("");
  async function save() {
    setPending(true); setError(""); setMessage("");
    try {
      const r = await fetch("/api/platform/landing-theme", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ theme: choice }) }),
        data = await r.json();
      if (!r.ok) throw Error(data.error || "Could not save.");
      setSaved(data.theme);
      setMessage(`${LANDING_THEMES[data.theme as LandingTheme].label} is live on the landing page. Visitors see it within 30 seconds.`);
    } catch (e) { setError(e instanceof Error ? e.message : "Please try again."); }
    finally { setPending(false); }
  }
  return (
    <section className="platform-feature-history landing-theme" aria-labelledby="landing-theme-heading">
      <header>
        <div>
          <span className="eyebrow">LANDING PAGE</span>
          <h2 id="landing-theme-heading"><Palette size={20} />Landing page theme</h2>
        </div>
      </header>
      <p className="platform-history-empty">The look of the public homepage at the root of your domain. Preview any theme in a new tab before you make it live; the saved choice applies to this environment only.</p>
      <div className="landing-theme-options" role="radiogroup" aria-label="Landing page theme">
        {KEYS.map((key) => (
          <div key={key} className={`landing-theme-option${choice === key ? " is-selected" : ""}`}>
            <button type="button" role="radio" aria-checked={choice === key} onClick={() => setChoice(key)} disabled={pending}>
              <span className={`landing-theme-swatch is-${key}`} aria-hidden="true"><i /><i /><i /><b /></span>
              <strong>{LANDING_THEMES[key].label}{saved === key && <em>Live</em>}</strong>
              <small>{LANDING_THEMES[key].description}</small>
              {choice === key && <Check size={16} className="landing-theme-check" aria-hidden="true" />}
            </button>
            <a href={`/?landing-theme=${key}`} target="_blank" rel="noreferrer">Preview <ExternalLink size={12} /></a>
          </div>
        ))}
      </div>
      <div className="landing-theme-actions">
        <Button type="button" className="action-btn is-primary" disabled={pending || choice === saved} onClick={() => void save()}>{pending ? "Saving…" : choice === saved ? "This theme is live" : `Make ${LANDING_THEMES[choice].label} live`}</Button>
        {message && <p role="status">{message}</p>}
        {error && <p role="alert" className="form-error">{error}</p>}
      </div>
    </section>
  );
}
