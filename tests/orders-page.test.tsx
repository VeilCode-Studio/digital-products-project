﻿import { expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { resetFakes, seedOrder, seedProduct, state } from "./fakes";
import { STORE_ID } from "../lib/store-config";
import OrdersPage from "../app/admin/(workspace)/orders/page";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => ({ value: "fixture-token" }) }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/admin/orders" }));

it("scopes both tabs to the workspace, omits secrets and paginates beyond the original limits", async () => {
  resetFakes();
  const p = seedProduct({ name: "Design guide" });
  for (let i = 0; i < 501; i++) seedOrder({ product_id: p.id, stripe_session_id: "session_" + i });
  seedOrder({ store_id: "other", email: "other@example.com" });
  const date = new Date(Date.now() - 86400000).toISOString();
  const checkout = {
    id: "unpaid", store_id: STORE_ID, product_id: p.id, stripe_session_id: null, stripe_price_id: null,
    amount: 100, currency: "usd", product_slug: p.slug, product_snapshot: null, created_at: date,
    expired_at: date, recovery_email: null, reminder_email: "private@example.com", recovered_at: null,
  };
  for(let i=0;i<51;i++) state.checkouts.push({...checkout,id:String(i)});
  state.checkouts.push({...checkout,store_id:"other"}, {...checkout,recovered_at:date}, {...checkout,expired_at:"2020-01-01T00:00:00Z"});
  const view = await OrdersPage({ searchParams: Promise.resolve({}) });
  const markup = renderToStaticMarkup(view);
  expect(markup).toContain("Design guide");
  expect(markup).toContain("1 to 5 of 501 orders");
  expect(markup).toContain(">51</span>");
  const payload = JSON.stringify(view.props.children[1].props);
  expect(payload).not.toContain("other@example.com");
  expect(payload).not.toContain("private@example.com");
  expect(payload).not.toContain("download_token_hash");
});

it("lands on one exact order when asked, and ignores a malformed id", async () => {
  resetFakes();
  const p = seedProduct({ name: "Design guide" });
  const wanted = seedOrder({ product_id: p.id, stripe_session_id: "cs_test_wanted_ABCD1234", email: "wanted@example.com" });
  for (let i = 0; i < 6; i++) seedOrder({ product_id: p.id, stripe_session_id: "cs_test_other_" + i });
  const one = renderToStaticMarkup(await OrdersPage({ searchParams: Promise.resolve({ order: wanted.id }) }));
  expect(one).toContain("1 to 1 of 1 order");
  expect(one).toContain("#ABCD1234");
  const all = renderToStaticMarkup(await OrdersPage({ searchParams: Promise.resolve({ order: "not-an-id\"><x" }) }));
  expect(all).toContain("1 to 5 of 7 orders");
});
