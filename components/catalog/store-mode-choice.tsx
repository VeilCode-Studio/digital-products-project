"use client";
import { Check, ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { StoreMode } from "@/lib/store-site";
import "./store-mode-choice.css";
export function StoreModeChoice({
  value,
  onChange,
  disabled = false,
  variant = "card",
}: {
  value: StoreMode | null;
  onChange: (value: StoreMode) => void;
  disabled?: boolean;
  /** "pill" is the compact two-button form used on signup: just the names, each in its own color. */
  variant?: "card" | "pill";
}) {
  if (variant === "pill")
    return (
      <div className="mode-pills" role="group" aria-label="Store type">
        {(["spotlight", "catalog"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            className={`mode-pill ${mode} ${value === mode ? "is-selected" : ""}`}
            disabled={disabled}
            onClick={() => onChange(mode)}
            aria-pressed={value === mode}
          >
            {value === mode && <Check size={16} aria-hidden="true" />}
            {mode === "spotlight" ? "Single Product" : "Multi Product"}
          </button>
        ))}
      </div>
    );
  return (
    <div className="site-mode-choices">
      {(["spotlight", "catalog"] as const).map((mode) => (
        <Button
          key={mode}
          type="button"
          variant="outline"
          className={`site-mode-choice ${value === mode ? "is-selected" : ""}`}
          disabled={disabled}
          onClick={() => onChange(mode)}
          aria-pressed={value === mode}
        >
          <span className={`site-mode-art ${mode}`} aria-hidden="true">
            <span className="mode-browser">
              <i />
              <i />
              <i />
            </span>
            {mode === "spotlight" ? (
              <span className="mode-spotlight">
                <i />
                <span>
                  <b />
                  <b />
                  <em />
                </span>
              </span>
            ) : (
              <span className="mode-catalog">
                <b />
                <span>
                  <i />
                  <i />
                  <i />
                </span>
              </span>
            )}
            <span className="mode-art-mark">
              <ArrowUpRight size={14} />
            </span>
          </span>
          <span className="site-mode-copy">
            <strong>
              {mode === "spotlight" ? "Single Product" : "Multi Product"}
              {value === mode && <Check size={17} />}
            </strong>
            <small>
              {mode === "spotlight"
                ? "A single page built around one product, with a clear way to buy."
                : "A full shop with several products and collections."}
            </small>
            <em>
              {mode === "spotlight"
                ? "Good for a launch or a signature product"
                : "Good for a brand, boutique or resource shop"}
            </em>
          </span>
        </Button>
      ))}
    </div>
  );
}
