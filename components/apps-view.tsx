"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AppWindow, ArrowRight, BellRing, Check, Gift, LoaderCircle, Pin, Plus, Printer, Search, ShoppingBag, Store, Timer, Truck, UsersRound, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { APPS, APP_KEYS, type AppDefinition, type AppKey } from "@/lib/apps";

const ICONS = { gift: Gift, users: UsersRound, timer: Timer, "shopping-bag": ShoppingBag, search: Search, truck: Truck, bell: BellRing, popup: AppWindow, printer: Printer, pin: Pin, workflow: Workflow, google: Store } as const;

export async function callApps(action: "install" | "remove", app: AppKey) {
  const response = await fetch("/api/admin/apps", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, app }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Something went wrong. Please try again.");
}

export function AppIcon({ app, size = 22 }: { app: AppKey; size?: number }) {
  const Icon = ICONS[(APPS[app] as AppDefinition).icon];
  return <span className={`app-icon app-icon-${app}`} aria-hidden="true"><Icon size={size} /></span>;
}

/** Installs one app from a page that needs it, then reloads that page. */
export function InstallAppButton({ app }: { app: AppKey }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <Button
      disabled={pending}
      onClick={async () => {
        setPending(true);
        try {
          await callApps("install", app);
          toast.success(`${APPS[app].name} installed`);
          router.refresh();
        } catch (failure) {
          toast.error((failure as Error).message);
          setPending(false);
        }
      }}
    >
      {pending ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />}
      {pending ? "Installing…" : `Install ${APPS[app].name}`}
    </Button>
  );
}

/** Shown in place of an app's dashboard page until the workspace installs it. */
export function AppNotInstalled({ app }: { app: AppKey }) {
  const def: AppDefinition = APPS[app];
  return (
    <section className="workspace-panel app-required" aria-labelledby="app-required-title">
      <AppIcon app={app} size={26} />
      <div>
        <span className="eyebrow">APP</span>
        <h2 id="app-required-title">Install {def.name} to use this page</h2>
        <p>{def.tagline}</p>
        <ul>{def.adds.map((item) => <li key={item}><Check size={15} aria-hidden="true" />{item}</li>)}</ul>
        <div className="app-required-actions">
          <InstallAppButton app={app} />
          <Button variant="outline" nativeButton={false} render={<Link href="/admin/apps" />}>See all apps</Button>
        </div>
      </div>
    </section>
  );
}

/** The Apps page (/admin/apps): every optional feature, with install and remove. */
export function AppsView({ installed }: { installed: AppKey[] }) {
  const router = useRouter();
  const [pending, setPending] = useState<AppKey | null>(null);
  const [removing, setRemoving] = useState<AppKey | null>(null);
  const has = (key: AppKey) => installed.includes(key);

  const run = async (action: "install" | "remove", app: AppKey) => {
    setPending(app);
    try {
      await callApps(action, app);
      toast.success(action === "install" ? `${APPS[app].name} installed` : `${APPS[app].name} removed`, {
        description: action === "install" ? APPS[app].setup.label : undefined,
      });
      setRemoving(null);
      router.refresh();
    } catch (failure) {
      toast.error((failure as Error).message);
    }
    setPending(null);
  };

  const order = [...APP_KEYS].sort((a, b) => Number(has(b)) - Number(has(a)));
  const removingDef: AppDefinition | null = removing ? APPS[removing] : null;

  return (
    <>
      <div className="apps-summary" role="status">
        <strong>{installed.length}</strong> of {APP_KEYS.length} apps installed
      </div>
      <div className="apps-grid">
        {order.map((key) => {
          const def: AppDefinition = APPS[key];
          const on = has(key);
          return (
            <article key={key} id={key} className={`app-card${on ? " is-installed" : ""}`} aria-labelledby={`app-${key}-name`}>
              <header>
                <AppIcon app={key} />
                <div>
                  <h2 id={`app-${key}-name`}>{def.name}</h2>
                  <span className="app-category">{def.category}</span>
                </div>
                {on && <span className="app-badge"><Check size={13} aria-hidden="true" />Installed</span>}
              </header>
              <p className="app-tagline">{def.tagline}</p>
              <ul className="app-adds">{def.adds.map((item) => <li key={item}>{item}</li>)}</ul>
              {def.planNote && <p className="app-plan-note">{def.planNote}</p>}
              <footer>
                {on ? (
                  <>
                    <Link href={def.setup.href} className="button primary small">Open<ArrowRight size={15} aria-hidden="true" /></Link>
                    <button type="button" className="button secondary small app-remove" disabled={pending === key} onClick={() => setRemoving(key)}>Remove</button>
                  </>
                ) : (
                  <button type="button" className="button primary small" disabled={pending === key} onClick={() => run("install", key)}>
                    {pending === key ? <LoaderCircle className="spin" size={15} /> : <Plus size={15} aria-hidden="true" />}
                    {pending === key ? "Installing…" : "Install"}
                  </button>
                )}
              </footer>
              {on && <p className="app-setup-hint">{def.setup.label}.</p>}
            </article>
          );
        })}
      </div>
      <p className="apps-footnote">Apps are free to install and remove. Removing one keeps its data and settings, so you can bring it back any time.</p>

      <AlertDialog open={!!removing} onOpenChange={(open) => { if (!open && !pending) setRemoving(null); }}>
        <AlertDialogContent positioning="viewport" className="app-remove-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removingDef?.name}?</AlertDialogTitle>
            <AlertDialogDescription>{removingDef?.stops}</AlertDialogDescription>
          </AlertDialogHeader>
          <p className="app-remove-keeps"><Check size={15} aria-hidden="true" />{removingDef?.keeps}</p>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={!!pending}>Keep it</AlertDialogCancel>
            <Button variant="destructive" disabled={!!pending} onClick={() => removing && run("remove", removing)}>
              {pending ? "Removing…" : "Remove app"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
