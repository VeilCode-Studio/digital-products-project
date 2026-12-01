"use client";
import { usePathname } from "next/navigation";
import Link from "next/link";
export function WorkspaceAccessBoundary({
  allowed,
  children,
}: {
  allowed: boolean;
  children: React.ReactNode;
}) {
  const path = usePathname();
  const recovery =
    /^\/admin\/(billing|orders|fulfillment|settings|platform)(\/|$)/.test(path);
  if (allowed || recovery) return children;
  return (
    <section className="billing-hero">
      <div>
        <p className="eyebrow">YOUR WORK IS SAVED</p>
        <h1>Ready for your next chapter?</h1>
        <p>
          Your 14-day trial has ended. Choose a plan to continue creating and
          selling. You can still manage billing and existing paid orders.
        </p>
        <Link href="/admin/billing">Choose your plan →</Link>
      </div>
    </section>
  );
}
