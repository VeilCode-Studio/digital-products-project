"use client";
import Link from "next/link";
import { useState } from "react";
import { Ellipsis, ExternalLink, Copy } from "lucide-react";
import { toast } from "sonner";
import { Table, TableHeader, TableHead, TableRow, TableBody, TableCell } from "../ui/table";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";
import { Checkbox } from "../ui/checkbox";
import { Button } from "../ui/button";
import { CatalogArtwork } from "../catalog-artwork";
import { DuplicateStoreButton } from "../duplicate-store-button";
import { DeleteStoreButton } from "../delete-store-button";

type Row = {
  id: string;
  name: string;
  src: string | null;
  type: string;
  store: string;
  price: string;
  live: boolean;
  /** Published, but its storefront isn't showing it. */
  hidden?: boolean;
  physical: boolean;
  manage: boolean;
  revision: number;
  url: string;
};
async function copyLinks(rows: Row[]) {
  try {
    await navigator.clipboard.writeText(
      rows.map((r) => new URL("/admin/products/" + r.id, location.origin).href).join("\n"),
    );
    toast.success("Editor links copied");
  } catch {
    toast.error("Clipboard unavailable. Open Edit to copy the address.");
  }
}

export function ProductRows({ rows }: { rows: Row[] }) {
  const [selected, set] = useState<string[]>([]);
  const checked = rows.filter((r) => selected.includes(r.id));
  return (
    <>
      {checked.length > 0 && (
        <div className="ws-note">
          {checked.length} selected
          <Button variant="ghost" onClick={() => copyLinks(checked)}>
            <Copy />
            Copy editor links
          </Button>
        </div>
      )}
      <Table className="ws-table ws-list">
        <TableHeader>
          <TableRow>
            <TableHead>
              <Checkbox
                aria-label="Select page"
                checked={checked.length === rows.length}
                indeterminate={checked.length > 0 && checked.length < rows.length}
                onCheckedChange={(v) => set(v ? rows.map((r) => r.id) : [])}
              />
            </TableHead>
            {["Product", "Type", "Store", "Price", "Status", "Actions"].map((h) => (
              <TableHead key={h}>{h}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.id} data-selected={selected.includes(r.id)}>
              <TableCell>
                <Checkbox
                  aria-label={"Select " + r.name}
                  checked={selected.includes(r.id)}
                  onCheckedChange={(v) =>
                    set((ids) => (v ? [...ids, r.id] : ids.filter((id) => id !== r.id)))
                  }
                />
              </TableCell>
              <TableCell>
                <Link className="ws-item" href={"/admin/products/" + r.id}>
                  <CatalogArtwork src={r.src} physical={r.physical} />
                  <strong>{r.name}</strong>
                </Link>
              </TableCell>
              <TableCell>{r.type}</TableCell>
              <TableCell>{r.store}</TableCell>
              <TableCell>{r.price}</TableCell>
              <TableCell>
                <span className={r.live && !r.hidden ? "ws-good" : "ws-draft"} title={r.hidden ? "Shoppers can’t see it until its storefront is published with it" : undefined}>{r.hidden ? "Hidden" : r.live ? "Live" : "Draft"}</span>
              </TableCell>
              <TableCell>
                <div className="ws-actions">
                  <Link href={"/admin/products/" + r.id}>Edit</Link>
                  <a
                    href={r.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={(r.live ? "View " : "Preview ") + r.name}
                  >
                    <ExternalLink size={17} />
                  </a>
                  <Popover>
                    <PopoverTrigger aria-label={"More actions for " + r.name}>
                      <Ellipsis size={19} />
                    </PopoverTrigger>
                    <PopoverContent align="end" className="ws-options">
                      <Button variant="ghost" onClick={() => copyLinks([r])}>
                        <Copy />
                        Copy editor link
                      </Button>
                      {r.manage && (
                        <>
                          <DuplicateStoreButton id={r.id} name={r.name} />
                          <DeleteStoreButton id={r.id} name={r.name} revision={r.revision} />
                        </>
                      )}
                    </PopoverContent>
                  </Popover>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </>
  );
}
