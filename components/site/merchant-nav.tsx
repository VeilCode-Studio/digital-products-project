import Link from "next/link";
import Image from "next/image";

/** The homepage bar. It stays in view while scrolling, and offers a signed-in owner only their dashboard. */
export function MerchantNav({ signedIn }: { signedIn: boolean }) {
  return (
    <header className="ph-bar">
      <div className="ph-nav">
        <Link href="/" className="ph-brand">
          <Image src="/brand/podstore-mark.svg" alt="" width={32} height={32} />
          PodStore
        </Link>
        <nav aria-label="Platform">
          <a href="#sell">What you can sell</a>
          <a href="#tools">Tools</a>
          <a href="#pricing">Pricing</a>
        </nav>
        <div className="ph-nav-actions">
          {signedIn ? (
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
