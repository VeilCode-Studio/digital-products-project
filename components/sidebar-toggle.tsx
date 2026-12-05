"use client";
import { useEffect, useState } from "react";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";

/** Remembered across visits; the workspace layout reads it so the page draws in the right shape. */
export const SIDEBAR_COOKIE = "podstore_sidebar";

/**
 * Folds the workspace sidebar to an icon rail and back. The shell carries the state as
 * data-sidebar, so the CSS does the work and pages never re-render. Ctrl/⌘ + . toggles it too.
 */
export function SidebarToggle({ initialCollapsed = false }: { initialCollapsed?: boolean }) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);

  useEffect(() => {
    const shell = document.querySelector<HTMLElement>(".admin-shell");
    if (shell) shell.dataset.sidebar = collapsed ? "collapsed" : "open";
    document.cookie = `${SIDEBAR_COOKIE}=${collapsed ? "collapsed" : "open"}; path=/admin; max-age=31536000; samesite=lax`;
  }, [collapsed]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key === ".") {
        event.preventDefault();
        setCollapsed((value) => !value);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const label = collapsed ? "Expand sidebar" : "Collapse sidebar";
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <button
      type="button"
      className="sidebar-toggle"
      aria-label={label}
      aria-expanded={!collapsed}
      title={`${label} (Ctrl + .)`}
      onClick={() => setCollapsed((value) => !value)}
    >
      <Icon size={18} aria-hidden="true" />
    </button>
  );
}
