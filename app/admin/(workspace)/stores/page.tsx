import { redirect } from "next/navigation";

/** Single-product stores now live in the one products list. */
export default function StoresPage() {
  redirect("/admin/products?type=physical&in=standalone");
}
