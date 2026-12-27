import { PlatformLegalPage, platformLegalMetadata } from "@/components/site/platform-legal-page";
import "../merchant-home.css";

export const dynamic = "force-dynamic";
export const metadata = platformLegalMetadata("refunds");
export default function Page() { return <PlatformLegalPage kind="refunds" />; }
