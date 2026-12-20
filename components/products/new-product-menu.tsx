"use client";

import Link from "next/link";
import { ChevronDown, FileDown, LayoutDashboard, Plus, Printer, Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

const CHOICES = [
  { href: "/admin/products/new", Icon: FileDown, title: "Digital product", text: "A guide, template or download with its own page" },
  { href: "/admin/products/new-store", Icon: Store, title: "Single-product store", text: "A physical product on a site of its own" },
  { href: "/admin/printful", Icon: Printer, title: "Print on demand", text: "Your design on a Printful product, printed per order" },
  { href: "/admin/site", Icon: LayoutDashboard, title: "In a storefront", text: "Add products to one of your branded storefronts" },
];

/** The one way to start any kind of product from the products list. */
export function NewProductMenu({overview=false,storefronts=true}:{overview?:boolean;storefronts?:boolean}={}) {
  return <DropdownMenu>
    <DropdownMenuTrigger render={<Button className="button primary prod-new" />}>
      <Plus size={17} aria-hidden /> {overview?"Add product":<>New product <ChevronDown size={15} aria-hidden /></>}
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" sideOffset={8} className="prod-new-menu" aria-label="Choose what to make">
      {CHOICES.filter(choice=>storefronts||choice.href!=="/admin/site").map(({ href, Icon, title, text }) => <DropdownMenuItem key={href} render={<Link href={href} />} className="prod-new-item">
        <span className="prod-new-icon" aria-hidden><Icon size={17} /></span>
        <span><strong>{title}</strong><small>{text}</small></span>
      </DropdownMenuItem>)}
    </DropdownMenuContent>
  </DropdownMenu>;
}
