"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Store,
  Sparkles,
  Radar,
  Globe,
  ShieldCheck,
  History,
  Power,
  LoaderCircle,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import {
  PLATFORM_FEATURES,
  type PlatformFeatureKey,
} from "@/lib/platform-feature-definitions";
import type { platformControlData } from "@/lib/platform-admin";
import { FeatureLog } from "./feature-log";
import { PartnerPlanAdmin, type Partner } from "./partner-plan-admin";
import { IntegrationHealthAdmin } from "./integration-health-admin";
import { CjWalletAdmin } from "./cj-wallet-admin";
import type { CjWallet } from "@/lib/cj-wallet";
import { LandingThemeAdmin } from "./landing-theme-admin";
import type { LandingTheme } from "@/lib/landing-theme-options";
import type { IntegrationAlert } from "@/lib/integration-health";
type Data = Awaited<ReturnType<typeof platformControlData>>;
const icons = { store: Store, sparkles: Sparkles, radar: Radar, globe: Globe };
export function PlatformControls({ initial, partners, integrations, landingTheme, wallet }: { initial: Data; partners: Partner[]; integrations: IntegrationAlert[]; landingTheme: LandingTheme; wallet: CjWallet | null }) {
  const [data, setData] = useState(initial),
    [selection, setSelection] = useState<{
      key: PlatformFeatureKey;
      enabled: boolean;
    } | null>(null),
    [reason, setReason] = useState(""),
    [confirmation, setConfirmation] = useState(""),
    [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const router = useRouter();
  const selected = selection && PLATFORM_FEATURES[selection.key];
  return (
    <div className="platform-controls">
      <header className="platform-control-hero">
        <div>
          <span className="eyebrow">PLATFORM OWNER</span>
          <h1>
            A little control.
            <br />
            Across the whole platform.
          </h1>
          <p>
            Decide what is available. Server-enforced switches pause features
            across every workspace.
          </p>
          <div className="platform-control-badges">
            <span>
              <ShieldCheck size={15} />
              Owner access only
            </span>
            <span
              className={
                data.environment === "production" ? "is-production" : ""
              }
            >
              {data.environment === "preview" ? "Staging" : data.environment}
            </span>
          </div>
        </div>
        <div className="platform-control-orbit" aria-hidden="true">
          <Power size={50} />
          <Store />
          <Sparkles />
          <Globe />
        </div>
      </header>
      <div className="platform-control-note">
        <ShieldCheck size={19} />
        <p>
          Changes apply to{" "}
          <strong>
            {data.environment === "preview" ? "staging" : data.environment}
          </strong>{" "}
          only, within five seconds. Saved data and paid-order handling are
          preserved. Reload open pages to refresh their navigation.
        </p>
      </div>
      {message && (
        <p className="platform-control-success" role="status">
          {message}
        </p>
      )}
      <section className="platform-feature-grid" aria-label="Platform features">
        {(
          Object.entries(PLATFORM_FEATURES) as [
            PlatformFeatureKey,
            (typeof PLATFORM_FEATURES)[PlatformFeatureKey],
          ][]
        ).map(([key, feature]) => {
          const row = data.rows.find((r) => r.key === key)!,
            Icon = icons[feature.icon];
          return (
            <article
              key={key}
              className="platform-feature-card"
              data-enabled={row.enabled}
            >
              <div className="platform-feature-top">
                <span className={`platform-feature-icon ${key}`}>
                  <Icon size={25} />
                </span>
                <div className="platform-feature-toggle">
                  <span aria-hidden="true">{row.enabled ? "On" : "Off"}</span>
                  <Switch
                    checked={row.enabled}
                    aria-label={feature.title}
                    disabled={pending}
                    onCheckedChange={(enabled) => {
                      setSelection({ key, enabled });
                      setReason("");
                      setConfirmation("");
                      setError("");
                    }}
                  />
                </div>
              </div>
              <span className="platform-feature-status">
                <i />
                {row.enabled ? "Available" : "Paused"}
              </span>
              <h2>{feature.title}</h2>
              <p>{feature.description}</p>
              <div className="platform-feature-impact">
                <strong>When paused</strong>
                <p>{feature.stops}</p>
              </div>
              <small>{feature.keeps}</small>
            </article>
          );
        })}
      </section>
      <section className="platform-feature-history">
        <header>
          <div>
            <span className="eyebrow">ACCOUNTABILITY, BUILT IN</span>
            <h2>
              <History size={20} />
              Recent changes
            </h2>
          </div>
          <Button
            variant="outline"
            className="action-btn is-neutral"
            onClick={async () => {
              setError("");
              try {
                const r = await fetch("/api/platform/features", {
                    cache: "no-store",
                  }),
                  next = await r.json();
                if (!r.ok) throw Error(next.error);
                setData(next);
              } catch (e) {
                setMessage(
                  e instanceof Error ? e.message : "Could not refresh.",
                );
              }
            }}
          >
            <RefreshCw size={15} />
            Refresh
          </Button>
        </header>
        {!data.history.length ? (
          <p className="platform-history-empty">
            All features start enabled. Your first change will appear here.
          </p>
        ) : (
          <div className="platform-history-list">
            {data.history.map((item) => (
              <article key={item.id}>
                <span className={item.enabled ? "is-on" : "is-off"}>
                  {item.enabled ? "Enabled" : "Paused"}
                </span>
                <div>
                  <strong>{PLATFORM_FEATURES[item.key].title}</strong>
                  <p>{item.reason}</p>
                </div>
                <time dateTime={item.created_at}>
                  {new Intl.DateTimeFormat("en-GB", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(new Date(item.created_at))}
                </time>
              </article>
            ))}
          </div>
        )}
      </section>
      <LandingThemeAdmin initial={landingTheme} />
      <IntegrationHealthAdmin initial={integrations} />
      <CjWalletAdmin initial={wallet} />
      <PartnerPlanAdmin initial={partners} />
      <FeatureLog />
      <p className="platform-control-footnote">
        Pausing stops new feature work. The platform still uses minimal
        resources to reject requests and retain data. Public media caches and
        requests already in progress may remain until they expire or finish.
      </p>
      <AlertDialog
        open={!!selection}
        onOpenChange={(open) => {
          if (!open && !pending) setSelection(null);
        }}
      >
        <AlertDialogContent
          positioning="viewport"
          className="platform-feature-dialog"
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {selection?.enabled ? "Enable" : "Pause"} {selected?.title}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {selection?.enabled
                ? "Restore access across every workspace in this environment."
                : selected?.stops}{" "}
              {selected?.keeps}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="platform-dialog-environment">
            Applies to{" "}
            <strong>
              {data.environment === "preview" ? "staging" : data.environment}
            </strong>{" "}
            · all workspaces
          </div>
          <label>
            <span>Reason for this change</span>
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={300}
              placeholder="For example: preparing a new release"
              disabled={pending}
            />
          </label>
          {selection && !selection.enabled && (
            <label>
              <span>
                Type <strong>DISABLE</strong> to confirm
              </span>
              <Input
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
                autoComplete="off"
                disabled={pending}
                aria-label="Type DISABLE to confirm"
              />
            </label>
          )}
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>
              Keep current setting
            </AlertDialogCancel>
            <Button
              variant={selection?.enabled ? "default" : "destructive"}
              disabled={
                pending ||
                reason.trim().length < 3 ||
                (!selection?.enabled && confirmation !== "DISABLE")
              }
              onClick={async () => {
                if (!selection) return;
                setPending(true);
                setError("");
                try {
                  const row = data.rows.find((r) => r.key === selection.key)!;
                  const r = await fetch("/api/platform/features", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        ...selection,
                        revision: row.revision,
                        environment: data.environment,
                        reason,
                        confirm: confirmation,
                      }),
                    }),
                    next = await r.json();
                  if (!r.ok)
                    throw Error(
                      next.error || "Could not save feature settings.",
                    );
                  setData(next);
                  setMessage(
                    `${PLATFORM_FEATURES[selection.key].title} ${selection.enabled ? "enabled" : "paused"}. Access updates within five seconds.`,
                  );
                  setSelection(null);
                  router.refresh();
                } catch (e) {
                  setError(
                    e instanceof Error ? e.message : "Could not save settings.",
                  );
                } finally {
                  setPending(false);
                }
              }}
            >
              {pending ? (
                <LoaderCircle size={16} className="animate-spin" />
              ) : (
                <Power size={16} />
              )}{" "}
              {pending
                ? "Saving…"
                : selection?.enabled
                  ? "Enable feature"
                  : "Pause feature"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
