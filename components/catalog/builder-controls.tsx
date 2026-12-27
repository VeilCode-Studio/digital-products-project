"use client";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

// Small form controls shared by the storefront studio and its block editor.

export function Segmented({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: string;
  items: [string, string][];
  onChange: (v: string) => void;
}) {
  return (
    <div className="builder-segmented" role="group" aria-label={label}>
      <span>{label}</span>
      <div>
        {items.map(([v, text]) => (
          <Button
            key={v}
            variant="outline"
            aria-pressed={value === v}
            className={value === v ? "is-selected" : ""}
            onClick={() => onChange(v)}
          >
            {text}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** Layout choices drawn as tiny diagrams (header, footer and search arrangements), styled in site-builder.css. */
export function LayoutPicker({
  label,
  kind,
  value,
  items,
  onChange,
}: {
  label: string;
  kind: "header" | "footer" | "search";
  value: string;
  items: [string, string][];
  onChange: (v: string) => void;
}) {
  return (
    <div className="builder-layout-picker" role="group" aria-label={label}>
      <span>{label}</span>
      <div>
        {items.map(([v, text]) => (
          <Button
            key={v}
            variant="outline"
            aria-pressed={value === v}
            className={value === v ? "is-selected" : ""}
            onClick={() => onChange(v)}
          >
            <span className={`mini-${kind}`} data-mini={v} aria-hidden="true">
              <i />
              <b />
              <em />
              <u />
            </span>
            {text}
          </Button>
        ))}
      </div>
    </div>
  );
}

export function Choice({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: string;
  items: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <label>
      {label}
      <Select
        items={items}
        value={value}
        onValueChange={(v) => onChange(v ?? "")}
      >
        <SelectTrigger aria-label={label}>
          <SelectValue placeholder="Choose an option" />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </label>
  );
}
