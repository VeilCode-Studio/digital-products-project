"use client";
import { EllipsisVertical } from "lucide-react";
import { toast } from "sonner";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogTitle, DialogClose } from "@/components/ui/dialog";

export async function copyText(text: string) {
  try { await navigator.clipboard.writeText(text); toast.success("Copied to clipboard"); }
  catch { toast.error("Couldn't copy. Select the text and copy it manually."); }
}

export function MoreActions({ name, items }: { name: string; items: Record<string, () => void> }) {
  return <DropdownMenu>
    <DropdownMenuTrigger aria-label={`Actions for ${name}`} className="mk-more"><EllipsisVertical size={18}/></DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="mk-menu">
      {Object.entries(items).map(([label, action]) => <DropdownMenuItem key={label} onClick={action}>{label}</DropdownMenuItem>)}
    </DropdownMenuContent>
  </DropdownMenu>;
}

export function Details({ title, close, children, side = false }: { title: string; close: () => void; children: React.ReactNode; side?: boolean }) {
  return <Dialog open onOpenChange={open => { if (!open) close(); }}>
    <DialogContent className={`mk-details${side ? " mk-side" : ""}`} overlayClassName="mk-overlay" aria-describedby={undefined}>
      <DialogTitle>{title}</DialogTitle>
      {children}
      <DialogClose className="button secondary">Close</DialogClose>
    </DialogContent>
  </Dialog>;
}
