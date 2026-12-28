"use client";
import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Check, ChevronLeft, ChevronRight, LoaderCircle, Search } from "lucide-react";
import { monaSans } from "@/app/studio-fonts";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AGE_GROUPS, AGE_LABELS, GENDER_LABELS, GENDERS, type AgeGroup, type Gender } from "@/lib/google-product";
import type { GoogleCategory } from "@/lib/google-taxonomy";
import type { ListingRow } from "@/lib/google-listings";
import { CategoryName, GoogleCategoryPicker } from "./category-picker";
import { callMerchant } from "./merchant-admin";
import { SuggestedDetails } from "./suggested-details";

const ALL = "all", KEEP = "keep", PAGE = 15;
const STATES = { live: null, draft: "Not live", hidden: "Hidden from search" } as const;
type Item = { value: string; label: string };

function Choice({ label, items, value, onChange }: { label: string; items: Item[]; value: string; onChange: (value: string) => void }) {
  return (
    <Select items={items} value={value} onValueChange={(next) => { if (next !== null) onChange(String(next)); }}>
      <SelectTrigger className="gl-select" aria-label={label}><SelectValue /></SelectTrigger>
      <SelectContent alignItemWithTrigger={false} className={monaSans.variable}>{items.map((item) => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
    </Select>
  );
}

/** What each product still needs for Google, and one change applied to many. */
export function ProductDetails({ rows, onRows, find = "" }: { find?: string; rows: ListingRow[] | null; onRows: (rows: ListingRow[]) => void }) {
  const [shop, setShop] = useState(ALL);
  const [show, setShow] = useState(find ? "all" : "todo");
  const [query, setQuery] = useState(find);
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [category, setCategory] = useState<GoogleCategory | null>(null);
  const [gender, setGender] = useState(KEEP);
  const [age, setAge] = useState(KEEP);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  if (!rows) return <section className="workspace-panel gm-empty"><h2>Your products couldn&apos;t be loaded</h2><p>Reload the page in a moment.</p></section>;
  if (!rows.length) return <section className="workspace-panel gm-empty"><h2>No physical products yet</h2><p>Products you make or ship appear here. Google Shopping doesn&apos;t list digital downloads from this feed.</p></section>;

  const shops = [...new Map(rows.map((row) => [row.shopId ?? "", row.shop]))].map(([value, label]) => ({ value: value || "none", label }));
  const words = query.trim().toLowerCase();
  const found = rows.filter((row) => (shop === ALL || (row.shopId ?? "none") === shop) && (!words || row.name.toLowerCase().includes(words)));
  const todo = found.filter((row) => row.problems.length);
  const list = show === "todo" ? todo : found;
  const pages = Math.max(1, Math.ceil(list.length / PAGE)), at = Math.min(page, pages - 1), visible = list.slice(at * PAGE, (at + 1) * PAGE);
  // Only what the filters show can be changed, so nothing out of sight is edited.
  const chosen = list.filter((row) => picked.has(row.id));
  const everything = chosen.length === list.length && list.length > 0;
  const toggle = (id: string) => setPicked((now) => { const next = new Set(now); if (!next.delete(id)) next.add(id); return next; });
  const change = { ...(category ? { category: category.id } : {}), ...(gender !== KEEP ? { gender: gender as Gender } : {}), ...(age !== KEEP ? { ageGroup: age as AgeGroup } : {}) };
  const overwrites = chosen.filter((row) => (change.category && row.category && row.category.id !== change.category) || (change.gender && row.gender && row.gender !== change.gender) || (change.ageGroup && row.ageGroup && row.ageGroup !== change.ageGroup)).length;
  const reset = (run: () => void) => { run(); setPage(0); };

  async function apply() {
    setConfirm(false); setBusy(true);
    try {
      const reply = await callMerchant<{ updated: number; failed: number; listings: ListingRow[] }>("apply", { ids: chosen.map((row) => row.id), ...change });
      onRows(reply.listings);
      setPicked(new Set()); setCategory(null); setGender(KEEP); setAge(KEEP);
      if (reply.failed) toast.warning(`${reply.updated} updated. ${reply.failed} couldn't be changed; try those again.`);
      else toast.success(`${reply.updated} product${reply.updated === 1 ? "" : "s"} updated.`);
    } catch (error) { toast.error((error as Error).message); }
    finally { setBusy(false); }
  }

  return (<>
    <SuggestedDetails rows={found} onRows={onRows} />
    <section className="workspace-panel gd">
      <div className="gd-filters">
        <div className="gm-shops" role="group" aria-label="Which products">
          <button type="button" aria-pressed={show === "todo"} onClick={() => reset(() => setShow("todo"))}>Need details <span>{todo.length}</span></button>
          <button type="button" aria-pressed={show === "all"} onClick={() => reset(() => setShow("all"))}>All <span>{found.length}</span></button>
        </div>
        {shops.length > 1 && <Choice label="Store" value={shop} onChange={(next) => reset(() => setShop(next))} items={[{ value: ALL, label: "All stores" }, ...shops]} />}
        <label className="gd-search"><Search size={15} aria-hidden /><input type="search" aria-label="Search products" placeholder="Search products" value={query} onChange={(event) => reset(() => setQuery(event.target.value))} /></label>
      </div>

      <div className={`gd-bulk${chosen.length ? " is-on" : ""}`} role="group" aria-label="Change the selected products">
        <strong>{chosen.length ? `Set on ${chosen.length} product${chosen.length === 1 ? "" : "s"}` : "Tick products to set several at once"}</strong>
        <span id="gd-category" className="gd-hidden">Google category</span>
        <div className="gd-category"><GoogleCategoryPicker value={category?.id} path={category?.path} onChange={setCategory} labelledBy="gd-category" placeholder="Google category: no change" /></div>
        <Choice label="Who it's for" value={gender} onChange={setGender} items={[{ value: KEEP, label: "Who it's for: no change" }, ...GENDERS.map((value) => ({ value, label: GENDER_LABELS[value] }))]} />
        <Choice label="Age group" value={age} onChange={setAge} items={[{ value: KEEP, label: "Age group: no change" }, ...AGE_GROUPS.map((value) => ({ value, label: AGE_LABELS[value] }))]} />
        <button type="button" className="action-btn is-primary" disabled={busy || !chosen.length || !Object.keys(change).length || chosen.length > 500} onClick={() => (overwrites ? setConfirm(true) : void apply())}>{busy && <LoaderCircle className="spin" aria-hidden />}Apply</button>
      </div>

      {list.length === 0 ? <p className="gm-notice is-ok"><Check size={15} aria-hidden />{words ? "No products match your search." : "Every product here has the details Google needs."}</p> : <>
        <div className="gd-table" role="table" aria-label="Products and what Google needs">
          <div className="gd-row gd-head" role="row">
            <span role="columnheader"><Checkbox aria-label={`Select all ${list.length}`} checked={everything} indeterminate={chosen.length > 0 && !everything} onCheckedChange={() => setPicked(everything ? new Set() : new Set(list.map((row) => row.id)))} /></span>
            <span role="columnheader">Product</span><span role="columnheader">Google category</span><span role="columnheader">For</span><span role="columnheader">What&apos;s missing</span><span role="columnheader" className="gd-hidden">Edit</span>
          </div>
          {visible.map((row) => (
            <div className="gd-row" role="row" key={row.id}>
              <span role="cell"><Checkbox aria-label={`Select ${row.name}`} checked={picked.has(row.id)} onCheckedChange={() => toggle(row.id)} /></span>
              <span role="cell" className="gd-product"><strong>{row.name}</strong><small>{row.shop}{STATES[row.state] && ` · ${STATES[row.state]}`}</small></span>
              <span role="cell" className={`gd-cat${row.category ? "" : " is-unset"}`}>{row.category ? row.category.path ? <CategoryName path={row.category.path} /> : `Category ${row.category.id}` : <em>Not set</em>}</span>
              <span role="cell" className={`gd-for${row.gender || row.ageGroup ? "" : " is-unset"}`}>{row.gender || row.ageGroup ? <>{row.gender && GENDER_LABELS[row.gender]}{row.gender && row.ageGroup && ", "}{row.ageGroup && AGE_LABELS[row.ageGroup].split(" (")[0].toLowerCase()}</> : <em>Not set</em>}</span>
              <span role="cell" className="gd-needs">{row.problems.length ? <ul>{row.problems.map((problem) => <li key={problem.text}>{problem.text}</li>)}</ul> : <span className="gm-ok"><Check size={14} aria-hidden />Ready</span>}</span>
              <span role="cell"><Link className="gm-link" href={`/admin/products/${encodeURIComponent(row.id)}#google`} aria-label={`Edit ${row.name}`}>Edit</Link></span>
            </div>
          ))}
        </div>
        {pages > 1 && <nav className="gd-pages" aria-label="Pages"><button type="button" aria-label="Previous page" disabled={at === 0} onClick={() => setPage(at - 1)}><ChevronLeft size={16} aria-hidden /></button><span>{at * PAGE + 1} to {Math.min(list.length, (at + 1) * PAGE)} of {list.length}</span><button type="button" aria-label="Next page" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}><ChevronRight size={16} aria-hidden /></button></nav>}
      </>}
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Replace details on {overwrites} product{overwrites === 1 ? "" : "s"}?</AlertDialogTitle><AlertDialogDescription>{overwrites === 1 ? "One of the products you ticked already has" : `${overwrites} of the products you ticked already have`} a different value. Applying replaces it. Fields left on “no change” stay as they are.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction className="action-btn is-primary" onClick={() => void apply()}>Replace and apply</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  </>);
}
