"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { StatePill } from "./customer-pill";
import { revenueText, shortDate, type Customer, type CustomerState } from "@/lib/platform-customers-shared";

const FILTERS: { key: string; label: string; states: CustomerState[] | null }[] = [
  { key: "all", label: "Everyone", states: null },
  { key: "paying", label: "Paying", states: ["paying"] },
  { key: "trial", label: "On trial", states: ["trial"] },
  { key: "stuck", label: "Stuck at signup", states: ["unverified", "no-store"] },
  { key: "lapsed", label: "Lapsed or owing", states: ["expired", "past-due"] },
  { key: "suspended", label: "Suspended", states: ["suspended"] },
];

export function CustomersTable({ customers }: { customers: Customer[] }) {
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const router = useRouter();
  // The whole row opens the customer. Links keep their own behaviour, and selecting an email doesn't navigate.
  const open = (event: React.MouseEvent, href: string) => {
    if ((event.target as HTMLElement).closest("a") || window.getSelection()?.toString()) return;
    if (event.ctrlKey || event.metaKey) window.open(href, "_blank", "noopener");
    else router.push(href);
  };
  const count = (states: CustomerState[] | null) => (states ? customers.filter((c) => states.includes(c.state)).length : customers.length);
  const active = FILTERS.find((f) => f.key === filter)!;
  const wanted = query.trim().toLowerCase();
  const rows = customers.filter((c) => (!active.states || active.states.includes(c.state)) && (!wanted || `${c.email} ${c.storeName}`.toLowerCase().includes(wanted)));
  return (
    <section className="customers-card">
      <div className="customers-tools">
        <div className="customers-filters" role="group" aria-label="Show">
          {FILTERS.map((f) => (
            <button key={f.key} type="button" aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>
              {f.label} <b>{count(f.states)}</b>
            </button>
          ))}
        </div>
        <label className="customers-search">
          <Search size={16} aria-hidden="true" />
          <Input type="search" aria-label="Search customers" placeholder="Search email or store" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
      </div>
      {rows.length === 0 ? (
        <p className="customers-empty">{customers.length ? "Nobody matches that." : "No customers yet. They appear here as soon as someone signs up."}</p>
      ) : (
        <div className="customers-scroll">
          <table className="customers-table">
            <thead>
              <tr><th>Customer</th><th>Status</th><th>Products</th><th>Orders</th><th>Sales</th><th>Joined</th><th>Last sign-in</th><th><span className="sr-only">Open</span></th></tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} onClick={(event) => open(event, `/admin/customers/${c.id}`)}>
                  <td>
                    <Link href={`/admin/customers/${c.id}`} className="customer-name">
                      <span aria-hidden="true">{(c.storeName || c.email).slice(0, 1).toUpperCase()}</span>
                      <span><strong>{c.storeName || "Unnamed"}</strong><small>{c.email}</small></span>
                    </Link>
                  </td>
                  <td><StatePill state={c.state} />{c.plan && <small className="customer-plan">{c.plan === "grow" ? "Grow" : "Launch"}</small>}</td>
                  <td>{c.products}</td>
                  <td>{c.orders}</td>
                  <td>{revenueText(c.revenue)}</td>
                  <td>{shortDate(c.createdAt)}</td>
                  <td>{shortDate(c.lastSignInAt)}</td>
                  <td><Link href={`/admin/customers/${c.id}`} className="customer-open" tabIndex={-1} aria-label={`Open ${c.storeName || c.email}`}><ChevronRight size={16} aria-hidden="true" /></Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
