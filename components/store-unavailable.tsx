import { Store } from "lucide-react";
import "./store-unavailable.css";

/** What anyone with a link sees while a store's trial or subscription has ended. No private details are shown. */
export function StoreUnavailable({ name }: { name?: string }) {
  return (
    <main className="store-unavailable">
      <div className="store-unavailable-card">
        <span className="store-unavailable-icon" aria-hidden="true"><Store size={30} /></span>
        <p className="store-unavailable-eyebrow">TEMPORARILY OFFLINE</p>
        <h1>{name ? `${name} isn’t available right now` : "This store isn’t available right now"}</h1>
        <p className="store-unavailable-text">
          The store is taking a break, so browsing and checkout are paused. Please check back soon.
        </p>
        <ul className="store-unavailable-notes">
          <li>Nothing was charged and no orders were lost.</li>
          <li>Already bought something? Your download and order emails still work.</li>
        </ul>
        <p className="store-unavailable-owner">Own this store? Sign in to your dashboard to bring it back online.</p>
      </div>
    </main>
  );
}
