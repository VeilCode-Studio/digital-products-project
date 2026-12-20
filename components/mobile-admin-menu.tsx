"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Menu, X } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "./ui/dialog";

export function MobileAdminMenu({ children, font }: { children: ReactNode; font: string }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const desktop = window.matchMedia("(min-width: 601px)");
    const closeOnResize = () => {
      if (desktop.matches) setOpen(false);
    };
    desktop.addEventListener("change", closeOnResize);
    return () => desktop.removeEventListener("change", closeOnResize);
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger className="mobile-nav-trigger" aria-label="Open navigation">
        <Menu size={22} aria-hidden />
      </DialogTrigger>
      <DialogContent
        fullScreen
        className={`mobile-nav-panel ${font}`}
        overlayClassName="mobile-nav-backdrop"
        showCloseButton={false}
        onClick={(event) => {
          if (event.target instanceof Element && event.target.closest("a[href]")) setOpen(false);
        }}
      >
        <DialogTitle className="mobile-nav-heading">Workspace navigation</DialogTitle>
        <DialogClose className="mobile-nav-close" aria-label="Close navigation">
          <X size={21} aria-hidden />
        </DialogClose>
        {children}
      </DialogContent>
    </Dialog>
  );
}
