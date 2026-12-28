import { redirect } from "next/navigation";

/** The go-live checklist is part of the setup guide now; old links and bookmarks still open it. */
export default function GoLivePage() { redirect("/admin/setup"); }
