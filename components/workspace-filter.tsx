"use client";
import { useRouter } from "next/navigation";
import { CalendarDays, Store, ArrowUpDown } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

export function WorkspaceFilter({
  label,
  options,
  value,
  icon,
}: {
  label: string;
  options: { label: string; value: string; href: string }[];
  value: string;
  icon?: "store" | "calendar" | "sort";
}) {
  const router = useRouter();
  const Icon =
    icon === "store" ? Store : icon === "calendar" ? CalendarDays : icon === "sort" ? ArrowUpDown : null;
  return (
    <Select
      items={options}
      value={value}
      onValueChange={(next) => {
        const target = options.find((o) => o.value === next);
        if (target) router.push(target.href, { scroll: false });
      }}
    >
      <SelectTrigger aria-label={label} className="ws-filter">
        {Icon && <Icon aria-hidden />}
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
