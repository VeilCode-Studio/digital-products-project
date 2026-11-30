"use client";
import { Check, ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { StoreMode } from "@/lib/store-site";
import "./store-mode-choice.css";
export function StoreModeChoice({
  value,
  onChange,
  disabled = false,
}: {
  value: StoreMode | null;
  onChange: (value: StoreMode) => void;
  disabled?: boolean;
}) {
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
              {mode === "spotlight" ? "Spotlight store" : "Catalog store"}
              {value === mode && <Check size={17} />}
            </strong>
            <small>
              {mode === "spotlight"
                ? "One hero product. A focused story and a clear path to buy."
                : "Room to grow. Multiple products, collections and a complete storefront."}
            </small>
            <em>
              {mode === "spotlight"
                ? "Great for a signature product or launch"
                : "Great for a brand, boutique or resource shop"}
            </em>
          </span>
        </Button>
      ))}
    </div>
  );
}
