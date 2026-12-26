"use client";
import { useAdminNavigation } from "./admin-nav";
import { SkPage } from "./admin-skeletons";

/**
 * The page area. From the moment a menu link is clicked it shows the next page's outline, without waiting
 * for the server. The page being left stays mounted but hidden, so it comes back if the move is cancelled.
 */
export function AdminContent({ children }: { children: React.ReactNode }) {
  const { opening } = useAdminNavigation();
  return (
    <>
      {opening && <div className="admin-content"><SkPage path={opening} /></div>}
      <main className="admin-content" hidden={!!opening}>{children}</main>
    </>
  );
}
