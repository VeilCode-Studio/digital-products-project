import { SiteMissing } from "@/components/catalog/site-missing";

// Reached only when something goes missing between the proxy's check and the page, or in a store without a
// storefront. Everything else is answered with a 404 status by app/global-not-found.tsx.
export default function ShopNotFound() {
  return <SiteMissing />;
}
