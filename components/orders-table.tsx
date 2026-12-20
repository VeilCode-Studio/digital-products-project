"use client";
import { useState, useEffect, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  ArrowDown,
  ArrowUp,
  CalendarDays,
  Download,
  Ellipsis,
  Info,
  Search,
  Store,
  Users,
  ShoppingBag,
} from "lucide-react";
import { csvCell } from "@/lib/csv";
import { CatalogArtwork } from "./catalog-artwork";
import { OrderResend } from "./order-resend";
import { RecoveryActions } from "./abandoned-checkouts";
import { delivery, deliveryLabels, status, type Delivery } from "./order-status";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "./ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table";

type Base = {
  id: string;
  productId: string;
  site?: string;
  product: string;
  src?: string | null;
  date: string;
  kind?: Delivery["kind"];
};
export type Purchase = Base &
  Delivery & {
    reference: string;
    session: string;
    customer: string;
    email: string;
    amount: number | null;
    currency: string | null;
  };
export type Recovery = Base & {
  quantity: number;
  email: string | null;
  recoveryUrl: string | null;
  amount: number;
  currency: string;
};
type Row = Purchase | Recovery;
type Option = { value: string; label: string };
type Props = {
  orders: Purchase[];
  abandoned: Recovery[];
  stores: Option[];
  storeName: string;
  now: number;
  days: number;
  /** An order to land on (from workspace search): the list narrows to it and its details open. */
  focus?: string;
};
const day = 86400000;
const dates = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const short = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
function money(r: Row) {
  return r.amount == null || !r.currency
    ? "—"
    : new Intl.NumberFormat("en-US", { style: "currency", currency: r.currency }).format(r.amount / 100);
}
function pick(labels: Record<string, string>) {
  return Object.entries(labels).map(([value, label]) => ({ value, label }));
}
function Filter({
  label,
  value,
  options,
  change,
  icon,
}: {
  label: string;
  value: string;
  options: Option[];
  change: (value: string) => void;
  icon?: ReactNode;
}) {
  return (
    <Select
      items={options}
      value={value}
      onValueChange={(v) => {
        if (v) change(v);
      }}
    >
      <SelectTrigger aria-label={label} className="ws-filter">
        {icon}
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
function exportRows(rows: Row[], lost: boolean) {
  const header = lost
    ? [
        "Product",
        "Quantity",
        "Abandoned at",
        "Amount (minor units)",
        "Currency",
        "Recovery email",
        "Recovery link available",
      ]
    : [
        "Session",
        "Email",
        "Product",
        "Amount (minor units)",
        "Currency",
        "Email status",
        "Fulfilment",
        "Purchased at",
        "Order",
        "Customer",
      ];
  const lines = rows.map((r) =>
    "session" in r
      ? [
          r.session,
          r.email,
          r.product,
          r.amount,
          r.currency,
          r.email_status,
          r.fulfillment_status ?? "",
          r.date,
          r.reference,
          r.customer,
        ]
      : [r.product, r.quantity, r.date, r.amount, r.currency, r.email, r.recoveryUrl ? "Yes" : "No"],
  );
  const csv = [header, ...lines].map((line) => line.map(csvCell).join(",")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  a.download = lost ? "abandoned-checkouts.csv" : "orders.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function Details({ order: o, number = false, open = false }: { order: Purchase; number?: boolean; open?: boolean }) {
  return (
    <Popover defaultOpen={open}>
      <PopoverTrigger
        className={number ? "oh-ref" : "oh-more"}
        aria-label={(number ? "View order " : "Actions for ") + o.reference}
      >
        {number ? o.reference : <Ellipsis size={21} />}
      </PopoverTrigger>
      <PopoverContent align={number ? "start" : "end"} className="oh-detail">
        <strong>Order {o.reference}</strong>
        <span>{o.customer}</span>
        <span>{o.email}</span>
        <span>{o.product}</span>
        <span>
          {dates.format(new Date(o.date))} · {money(o)}
        </span>
        {o.kind === "physical" ? (
          <Link href={"/admin/fulfillment?status=" + delivery(o) + "#order-" + o.id}>
            Manage in Fulfilment
          </Link>
        ) : (
          <OrderResend email={o.email} sessionId={o.session} />
        )}
      </PopoverContent>
    </Popover>
  );
}
function Product({ row }: { row: Row }) {
  return (
    <div className="ws-item">
      <CatalogArtwork physical={row.kind === "physical"} src={row.src ?? null} />
      <strong>
        {"quantity" in row && row.quantity > 1 ? row.quantity + " × " : ""}
        {row.product}
      </strong>
    </div>
  );
}
function PurchaseRow({ row: r, focused = false }: { row: Purchase; focused?: boolean }) {
  const [first, ...rest] = r.customer.split(/\s+/);
  return (
    <TableRow>
      <TableCell>
        <Details order={r} number open={focused} />
      </TableCell>
      <TableCell title={r.email}>
        {first ? first + (rest.length ? " " + rest.at(-1)?.[0] + "." : "") : r.email}
      </TableCell>
      <TableCell>
        <Product row={r} />
      </TableCell>
      <TableCell>{dates.format(new Date(r.date))}</TableCell>
      <TableCell>{money(r)}</TableCell>
      <TableCell>{status(r)}</TableCell>
      <TableCell>
        <Details order={r} />
      </TableCell>
    </TableRow>
  );
}
function RecoveryRow({ row: r, days, storeName }: { row: Recovery; days: number; storeName: string }) {
  const expires = Date.parse(r.date) + days * day;
  return (
    <TableRow>
      <TableCell>
        <Product row={r} />
      </TableCell>
      <TableCell>{short.format(new Date(r.date))}</TableCell>
      <TableCell>{money(r)}</TableCell>
      <TableCell title={r.email ?? undefined}>{r.email ? "Email available" : <em>No email</em>}</TableCell>
      <TableCell>
        {r.recoveryUrl ? (
          <span className="oh-active" title={"Valid until " + dates.format(expires)}>
            Active
          </span>
        ) : (
          "Unavailable"
        )}
      </TableCell>
      <TableCell>
        <RecoveryActions entry={r} storeName={storeName} expires={expires} />
      </TableCell>
    </TableRow>
  );
}

export function OrdersTable({ orders, abandoned, stores, storeName, now, days, focus }: Props) {
  const target = focus ? orders.find((o) => o.id === focus) : undefined;
  const [lost, setLost] = useState(false),
    [store, setStore] = useState("all"),
    [filter, setFilter] = useState("all"),
    [period, setPeriod] = useState("all");
  const [text, setText] = useState(target?.reference ?? ""),
    [query, setQuery] = useState(target?.reference.toLowerCase() ?? "");
  const [page, setPage] = useState(1),
    [size, setSize] = useState(5),
    [asc, setAsc] = useState(false);
  useEffect(() => {
    if (text.trim().toLowerCase() === query) return;
    const t = setTimeout(() => {
      setQuery(text.trim().toLowerCase());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [text, query]);
  const scoped = (r: Row) => store === "all" || r.site === store;
  const paid = orders.filter(scoped),
    expired = abandoned.filter(scoped);
  const since = period === "all" ? 0 : now - Number(period) * day;
  const rows: Row[] = (lost ? expired : paid).filter((r) => {
    if (Date.parse(r.date) < since) return false;
    const key = "session" in r ? delivery(r) : r.email ? "contact" : "none";
    if (filter !== "all" && filter !== key) return false;
    const fields = [
      r.product,
      r.email,
      ...("session" in r ? [r.customer, r.reference, r.session, r.id] : []),
    ];
    return !query || fields.some((f) => f?.toLowerCase().includes(query));
  });
  if (asc) rows.reverse();
  const pages = Math.ceil(rows.length / size),
    current = Math.max(1, Math.min(page, pages)),
    start = (current - 1) * size;
  const visible = rows.slice(start, start + size);
  const reset = (isLost: boolean) => {
    setLost(isLost);
    setFilter("all");
    setText("");
    setQuery("");
    setPeriod(isLost ? String(days) : "all");
    setPage(1);
    setAsc(false);
  };
  const pageNumbers = Array.from({ length: pages }, (_, i) => i + 1).filter(
    (n) => pages <= 5 || n === 1 || n === pages || Math.abs(n - current) <= 1,
  );
  const headers = lost
    ? ["Product", "Abandoned", "Amount", "Contact", "Recovery link", "Actions"]
    : ["Order", "Customer", "Product", "Date", "Amount", "Delivery", "Actions"];
  const range = (lost ? [7, 14, days] : [7, 14, 30, 90]).map((n) => ({
    label: "Last " + n + " days",
    value: String(n),
  }));
  const places = [
    { value: "all", label: "All stores" },
    { value: "standalone", label: "Standalone" },
    ...stores,
  ];
  return (
    <div className="ws oh">
      <header className="ws-title">
        <h1>Orders</h1>
        <Filter
          label="Store"
          icon={<Store />}
          options={places}
          value={store}
          change={(v) => {
            setStore(v);
            setPage(1);
          }}
        />
        <Button
          className="button primary prod-new"
          disabled={!rows.length || query !== text.trim().toLowerCase()}
          onClick={() => exportRows(rows, lost)}
        >
          <Download />
          Export CSV
        </Button>
      </header>
      <Tabs
        className="ws-card oh-panel"
        value={lost ? "lost" : "paid"}
        onValueChange={(v) => reset(v === "lost")}
      >
        <TabsList variant="line" aria-label="Order type">
          <TabsTrigger value="paid">
            Purchases <span>{paid.length}</span>
          </TabsTrigger>
          <TabsTrigger value="lost">
            Abandoned checkouts <span>{expired.length}</span>
          </TabsTrigger>
        </TabsList>
        {["paid", "lost"].map((tab) => (
          <TabsContent key={tab} value={tab}>
            {tab === (lost ? "lost" : "paid") && (
              <>
                <div className="oh-tools">
                  <div className="ws-search" role="search">
                    <Search size={18} />
                    <Input
                      aria-label={lost ? "Search by product or email" : "Search order, customer or product"}
                      placeholder={lost ? "Search by product or email" : "Search order, customer or product"}
                      type="search"
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                    />
                  </div>
                  <Filter
                    label={lost ? "Contact" : "Delivery"}
                    icon={lost ? <Users /> : null}
                    options={
                      lost
                        ? pick({ all: "All contacts", contact: "Email available", none: "No email" })
                        : pick({ all: "All delivery statuses", ...deliveryLabels })
                    }
                    value={filter}
                    change={(v) => {
                      setFilter(v);
                      setPage(1);
                    }}
                  />
                  <Filter
                    label="Dates"
                    icon={<CalendarDays />}
                    options={lost ? range : [{ value: "all", label: "All dates" }, ...range]}
                    value={period}
                    change={(v) => {
                      setPeriod(v);
                      setPage(1);
                    }}
                  />
                </div>
                {lost && (
                  <p className="oh-info">
                    <Info size={17} />
                    Recovery links are valid for {days} days.
                  </p>
                )}
                {visible.length ? (
                  <>
                    <Table className={"ws-table " + (lost ? "oh-recovery" : "oh-paid")}>
                      <TableHeader>
                        <TableRow>
                          {headers.map((h) => (
                            <TableHead
                              key={h}
                              aria-sort={h === "Date" ? (asc ? "ascending" : "descending") : undefined}
                            >
                              {h === "Date" ? (
                                <button
                                  className="oh-sort"
                                  onClick={() => {
                                    setAsc(!asc);
                                    setPage(1);
                                  }}
                                >
                                  Date {asc ? <ArrowUp size={16} /> : <ArrowDown size={16} />}
                                </button>
                              ) : (
                                h
                              )}
                            </TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {visible.map((r) =>
                          "session" in r ? (
                            <PurchaseRow key={r.id} row={r} focused={r.id === focus} />
                          ) : (
                            <RecoveryRow
                              key={r.id}
                              row={r}
                              storeName={stores.find((s) => s.value === r.site)?.label ?? storeName}
                              days={days}
                            />
                          ),
                        )}
                      </TableBody>
                    </Table>
                    <footer className="ws-pages">
                      <span aria-live="polite">
                        {start + 1} to {start + visible.length} of {rows.length} {lost ? "checkout" : "order"}
                        {rows.length !== 1 ? "s" : ""}
                      </span>
                      <div>
                        Rows per page{" "}
                        <Filter
                          label="Rows per page"
                          value={String(size)}
                          options={pick({ 5: "5", 10: "10", 25: "25", 50: "50" })}
                          change={(v) => {
                            setSize(Number(v));
                            setPage(1);
                          }}
                        />
                      </div>
                      <nav aria-label="Order pages">
                        <Button
                          variant="outline"
                          disabled={current === 1}
                          aria-label="Previous page"
                          onClick={() => setPage(current - 1)}
                        >
                          <ArrowLeft />
                        </Button>
                        {pageNumbers.map((n, i) => (
                          <span key={n}>
                            {i > 0 && n - pageNumbers[i - 1] > 1 && "…"}
                            <Button
                              variant="outline"
                              aria-current={n === current ? "page" : undefined}
                              onClick={() => setPage(n)}
                            >
                              {n}
                            </Button>
                          </span>
                        ))}
                        <Button
                          variant="outline"
                          disabled={current === pages}
                          aria-label="Next page"
                          onClick={() => setPage(current + 1)}
                        >
                          <ArrowRight />
                        </Button>
                      </nav>
                    </footer>
                  </>
                ) : (
                  <div className="empty-state">
                    <ShoppingBag />
                    <h3>
                      {query || period !== (lost ? String(days) : "all") || filter !== "all"
                        ? "No matches"
                        : lost
                          ? "No abandoned checkouts"
                          : "No purchases yet"}
                    </h3>
                    {query ||
                    filter !== "all" ||
                    store !== "all" ||
                    period !== (lost ? String(days) : "all") ? (
                      <Button
                        variant="outline"
                        onClick={() => {
                          reset(lost);
                          setStore("all");
                        }}
                      >
                        Clear filters
                      </Button>
                    ) : (
                      <p>
                        {lost
                          ? "Unpaid checkouts appear here after they expire."
                          : "Paid orders will appear here."}
                      </p>
                    )}
                  </div>
                )}
              </>
            )}
          </TabsContent>
        ))}
      </Tabs>
      {!lost && <p className="oh-foot">Amounts are gross payments. Manage refunds and disputes in Stripe.</p>}
    </div>
  );
}
