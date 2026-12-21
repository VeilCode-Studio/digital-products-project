"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

/** The top bar's title: a trail back to the list on a customer's page, the plain name everywhere else. */
export function TopbarTitle() {
  const pathname = usePathname();
  if (!pathname?.startsWith("/admin/customers/")) return <span>Studio workspace</span>;
  return (
    <nav className="cd-crumbs" aria-label="Breadcrumb">
      <Link href="/admin">Studio workspace</Link>
      <i aria-hidden="true">/</i>
      <Link href="/admin/customers">Customers</Link>
      <i aria-hidden="true">/</i>
      <span aria-current="page">Customer details</span>
    </nav>
  );
}
