import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const owner = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("../lib/auth", () => ({ ownerUser: async () => owner.user }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh() {} }),
  notFound: () => { throw new Error("not found"); },
  redirect: (url: string) => { throw new Error(`redirect:${url}`); },
}));
vi.mock("../lib/onboarding-mode", () => ({ onboardingEnabled: () => true }));

import { MerchantNav } from "../components/site/merchant-nav";
import AccountPage from "../app/auth/[screen]/page";

const signup = () => AccountPage({ params: Promise.resolve({ screen: "signup" }), searchParams: Promise.resolve({}) });

describe("signed-in owners", () => {
  it("get a dashboard link instead of sign-in and signup", () => {
    const html = renderToStaticMarkup(<MerchantNav signedIn />);
    expect(html).toContain('href="/admin"');
    expect(html).not.toContain("/admin/login");
    expect(html).not.toContain("/auth/signup");
  });
  it("are redirected away from signup", async () => {
    owner.user = { id: "owner" };
    await expect(signup()).rejects.toThrow("redirect:/admin");
  });
  it("leaves visitors able to sign in and sign up", () => {
    const html = renderToStaticMarkup(<MerchantNav signedIn={false} />);
    expect(html).toContain("/admin/login");
    expect(html).toContain("/auth/signup");
  });
});
