import "../admin-ui.css";
import "../admin-theme.css";
import "../admin/mobile-navigation.css";
import { AdminShell } from "@/components/admin-shell";
import { Probe } from "./probe";
export const metadata = { robots: { index: false, follow: false } };
export default function L({ children }: { children: React.ReactNode }) {
  return <AdminShell owner={{ email: "test@example.com", user_metadata: {} }} platformAdmin storeName="Test shop"><Probe />{children}</AdminShell>;
}
