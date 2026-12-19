import { BarChart3, BookOpen, Box, FileCode2, LayoutGrid, Package, Settings, Shirt, ShoppingBag, Users } from "lucide-react";

const NAV = [
  { Icon: LayoutGrid, label: "Overview" },
  { Icon: Package, label: "Products", active: true },
  { Icon: ShoppingBag, label: "Orders" },
  { Icon: Users, label: "Customers" },
  { Icon: BarChart3, label: "Analytics" },
  { Icon: Settings, label: "Settings" },
];
const PRODUCTS = [
  { Icon: Shirt, name: "Signature Tee", meta: "Print on demand", price: "$32" },
  { Icon: BookOpen, name: "The Stillness Guide", meta: "Digital download", price: "$18" },
  { Icon: FileCode2, name: "Notion OS Template", meta: "Digital download", price: "$29" },
];
const ORDERS = [
  { id: "#1042", item: "Signature Tee · M", status: "Shipped" },
  { id: "#1041", item: "The Stillness Guide", status: "Delivered" },
  { id: "#1040", item: "Notion OS Template", status: "Delivered" },
];

/** The studio themes' hero: an illustrative PodStore dashboard drawn in HTML, with a checkout card beside it. */
export function LandingMockup() {
  return (
    <div className="ph-mock" role="img" aria-label="The PodStore dashboard: products, recent orders and a checkout">
      <div className="ph-mock-window" aria-hidden="true">
        <div className="ph-mock-chrome"><i /><i /><i /><span>podstore.app/admin/products</span></div>
        <div className="ph-mock-body">
          <aside>
            <b><Box size={13} />PodStore</b>
            {NAV.map(({ Icon, label, active }) => (
              <span key={label} className={active ? "is-active" : undefined}><Icon size={12} />{label}</span>
            ))}
          </aside>
          <div className="ph-mock-main">
            <div className="ph-mock-head"><strong>Products</strong><em>+ New product</em></div>
            <div className="ph-mock-products">
              {PRODUCTS.map(({ Icon, name, meta, price }) => (
                <div key={name}>
                  <span className="ph-mock-art"><Icon size={26} strokeWidth={1.5} /></span>
                  <strong>{name}</strong>
                  <small>{meta}</small>
                  <b>{price}</b>
                </div>
              ))}
            </div>
            <div className="ph-mock-orders">
              <div className="ph-mock-orders-head"><strong>Recent orders</strong><span>Live sales <b>$598</b></span></div>
              {ORDERS.map((o) => (
                <div key={o.id}><span>{o.id}</span><span>{o.item}</span><em>{o.status}</em></div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="ph-mock-cart" aria-hidden="true">
        <strong>Cart</strong>
        <div><span>Signature Tee</span><b>$32.00</b></div>
        <div><span>The Stillness Guide</span><b>$18.00</b></div>
        <div className="ph-mock-total"><span>Total</span><b>$50.00</b></div>
        <em>Checkout</em>
      </div>
    </div>
  );
}
