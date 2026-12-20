"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";

export function ProductSearch({ query }: { query: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);
  useEffect(() => {
    // Let back/forward and Clear filters update the field without overwriting newer typing.
    if (input.current && timer.current === undefined && input.current.value.trim() !== query) {
      input.current.value = query;
    }
  }, [query]);

  function scheduleSearch() {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      const term = input.current?.value.trim() ?? "";
      const url = new URL(window.location.href);
      if (term) url.searchParams.set("q", term);
      else url.searchParams.delete("q");
      url.searchParams.delete("page");
      router.replace(url.pathname + url.search, { scroll: false });
    }, 300);
  }

  return (
    <div role="search" className="ws-search">
      <Search size={18} aria-hidden />
      <Input
        ref={input}
        type="search"
        name="q"
        aria-label="Search by name or SKU"
        placeholder="Search by name or SKU"
        defaultValue={query}
        maxLength={80}
        onChange={(event) => {
          if (!(event.nativeEvent as InputEvent).isComposing) scheduleSearch();
        }}
        onCompositionStart={() => window.clearTimeout(timer.current)}
        onCompositionEnd={scheduleSearch}
      />
    </div>
  );
}
