"use client";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { monaSans } from "@/app/studio-fonts";
import { LINK_GROUPS, type LinkChoice } from "@/lib/link-choices";

/** Picks what a link opens: a storefront, a collection or a product. */
export function LinkChoiceSelect({ choices, value, onChange, labelledBy, label, disabled, small }: {
  choices: LinkChoice[];
  value: string | null;
  onChange: (value: string) => void;
  labelledBy?: string;
  label?: string;
  disabled?: boolean;
  small?: boolean;
}) {
  const shown = choices.filter((choice) => !choice.hidden || choice.value === value);
  return <Select items={shown} value={value} onValueChange={(next) => { if (next !== null) onChange(String(next)); }}>
    <SelectTrigger aria-labelledby={labelledBy} aria-label={label} className={`sl-trigger${small ? " sl-trigger-sm" : ""}`} disabled={disabled}><SelectValue placeholder="Choose a page" /></SelectTrigger>
    <SelectContent className={`${monaSans.variable} sl-choices`} alignItemWithTrigger={false}>{LINK_GROUPS.map((group) => {
      // What shoppers can open comes first.
      const entries = shown.filter((choice) => choice.group === group).sort((a, b) => Number(!!a.off) - Number(!!b.off));
      return entries.length > 0 && <SelectGroup key={group}>
        <SelectLabel>{group}</SelectLabel>
        {entries.map((choice) => <SelectItem key={choice.value} value={choice.value}>{choice.label}{choice.off && <small>Not live</small>}</SelectItem>)}
      </SelectGroup>;
    })}</SelectContent>
  </Select>;
}
