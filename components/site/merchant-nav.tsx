import Link from "next/link";
import Image from "next/image";

/** The bar on the homepage and pricing page. It stays in view while scrolling, and offers a signed-in owner only their dashboard. */
export function MerchantNav({ signedIn }: { signedIn?: boolean }) {
  return (
    <header className="ph-bar">
      <div className="ph-nav">
        <Link href="/" className="ph-brand">
          <Image src="/brand/podstore-mark.svg" alt="" width={32} height={32} />
          PodStore
        </Link>
        <nav aria-label="Platform">
          <Link href="/#sell">What you can sell</Link>
          <Link href="/#tools">Tools</Link>
          <Link href="/#pricing">Pricing</Link>
        </nav>
        <div className="ph-nav-actions">
          {signedIn === undefined ? null : signedIn ? (
            <Link href="/admin" className="ph-pill">
              Dashboard
            </Link>
          ) : (
            <>
              <Link href="/admin/login">Sign in</Link>
              <Link href="/auth/signup" className="ph-pill">
                Start trial
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export function MerchantFooter() {
  return (
    <footer className="ph-footer">
      <strong>PodStore</strong>
      <nav aria-label="Footer">
        <Link href="/admin">Dashboard</Link>
        <Link href="/shop">Shop</Link>
        <Link href="/terms">Terms</Link>
        <Link href="/subscription-terms">Subscription terms</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/support">Support</Link>
      </nav>
      <span>© {new Date().getFullYear()} PodStore</span>
    </footer>
  );
}
