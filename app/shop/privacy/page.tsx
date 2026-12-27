import { LegalPage, shopLegalMetadata } from "@/components/site/legal-page";
import "../../studio.css";

export const dynamic = "force-dynamic";
export const generateMetadata = () => shopLegalMetadata("privacy");
export default function Page() { return <LegalPage kind="privacy" />; }
