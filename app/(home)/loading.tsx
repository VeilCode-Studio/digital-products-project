import "../merchant-home.css";

// The homepage opens on a dark full-screen hero, so the wait looks the same and nothing flashes.
export default function Loading() {
  return (
    <div id="vc-home" aria-busy="true">
      <p className="ph-loading" role="status">
        Loading PodStore
      </p>
    </div>
  );
}
