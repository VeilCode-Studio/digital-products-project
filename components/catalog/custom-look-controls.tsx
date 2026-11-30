"use client";
import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { generateSiteLook, SITE_FONTS, type SiteLook } from "@/lib/store-site";
import { onAccent } from "@/lib/color-contrast";
import { Shuffle } from "lucide-react";

/** No-code theme controls shared by product creation and the editor. */
export function CustomLookControls({
  value,
  onChange,
  brief = "",
  disabled = false,
}: {
  value: SiteLook;
  onChange: (look: SiteLook) => void;
  brief?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const patch = (next: Partial<SiteLook>) => onChange({ ...value, ...next });
  return (
    <div className="custom-look-controls">
      <div
        className="custom-look-sample"
        aria-label="Your custom theme preview"
        style={{
          background: value.background,
          color: value.text,
          borderRadius: value.radius,
        }}
      >
        <span style={{ background: value.surface, borderRadius: value.radius }}>
          Your brand, your way
        </span>
        <strong
          style={{
            fontFamily:
              value.font === "fraunces" ? "Georgia, serif" : "sans-serif",
          }}
        >
          Make it yours.
        </strong>
        <p style={{ color: value.muted }}>
          A look that belongs to your business.
        </p>
        <b
          style={{
            background: value.accent,
            color: onAccent(value.accent),
            borderRadius: Math.min(value.radius, 24),
          }}
        >
          Explore the collection ↗
        </b>
      </div>
      <div className="custom-look-colors">
        {(
          [
            ["background", "Background"],
            ["surface", "Surfaces"],
            ["text", "Headlines"],
            ["muted", "Body text"],
            ["accent", "Buttons & accents"],
          ] as const
        ).map(([key, label]) => (
          <label key={key} htmlFor={`${id}-${key}`}>
            <span>{label}</span>
            <div>
              <Input
                type="color"
                value={
                  /^#[0-9a-f]{6}$/i.test(value[key]) ? value[key] : "#ffffff"
                }
                aria-label={`Pick ${label.toLowerCase()} color`}
                disabled={disabled}
                onChange={(e) => patch({ [key]: e.target.value })}
              />
              <Input
                id={`${id}-${key}`}
                value={value[key]}
                maxLength={7}
                aria-label={`${label} hex value`}
                disabled={disabled}
                onChange={(e) => patch({ [key]: e.target.value })}
              />
            </div>
          </label>
        ))}
      </div>
      <div className="custom-look-type">
        <label>
          <span>Heading font</span>
          <Select
            value={value.font}
            items={SITE_FONTS.map(f=>({value:f,label:({inter:'Inter',space:'Space Grotesk',fraunces:'Fraunces',bricolage:'Bricolage Grotesque',manrope:'Manrope',jakarta:'Plus Jakarta Sans'})[f]}))}
            disabled={disabled}
            onValueChange={(v) => v && patch({ font: v as SiteLook["font"] })}
          >
            <SelectTrigger aria-label="Custom heading font">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SITE_FONTS.map((f) => (
                <SelectItem key={f} value={f}>
                  {
                    {
                      inter: "Inter",
                      space: "Space Grotesk",
                      fraunces: "Fraunces",
                      bricolage: "Bricolage Grotesque",
                      manrope: "Manrope",
                      jakarta: "Plus Jakarta Sans",
                    }[f]
                  }
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <label>
          <span>Body font</span>
          <Select
            value={value.bodyFont}
            items={(['inter','manrope','jakarta'] as const).map(f=>({value:f,label:({inter:'Inter',manrope:'Manrope',jakarta:'Plus Jakarta Sans'})[f]}))}
            disabled={disabled}
            onValueChange={(v) =>
              v && patch({ bodyFont: v as SiteLook["bodyFont"] })
            }
          >
            <SelectTrigger aria-label="Custom body font">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(["inter", "manrope", "jakarta"] as const).map((f) => (
                <SelectItem key={f} value={f}>
                  {
                    {
                      inter: "Inter",
                      manrope: "Manrope",
                      jakarta: "Plus Jakarta Sans",
                    }[f]
                  }
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      </div>
      <label className="custom-look-radius" htmlFor={`${id}-radius`}>
        Corner softness <span>{value.radius}px</span>
        <Input
          id={`${id}-radius`}
          type="range"
          min={0}
          max={40}
          value={value.radius}
          disabled={disabled}
          onChange={(e) => patch({ radius: Number(e.target.value) })}
        />
      </label>
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        onClick={() =>
          onChange(generateSiteLook(brief, Math.floor(Math.random() * 1000000)))
        }
      >
        <Shuffle size={16} />
        Try another direction
      </Button>
      <p className="field-help">
        Your colors and typography are saved with this product. Text contrast is
        checked before saving.
      </p>
    </div>
  );
}
