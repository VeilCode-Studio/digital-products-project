"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ResendVerification } from "./resend-verification";
import { signupVisitor } from "@/lib/signup-visitor";
import { ArrowLeft } from "lucide-react";
import type { PlanChoice } from "@/lib/plan-choice";

export function AccountForm({
  mode,
  choice = null,
}: {
  mode: "signup" | "recover" | "reset" | "confirm";
  choice?: PlanChoice | null;
}) {
  const router = useRouter();
  const [sentTo, setSentTo] = useState("");
  const [fields, setFields] = useState({ name: "", email: "" });
  const [linkEmail, setLinkEmail] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(mode === "confirm");
  const tokens = useRef<Record<string, string> | null>(null);
  const started = useRef(false);
  useEffect(() => {
    if ((mode !== "reset" && mode !== "confirm") || started.current) return;
    started.current = true;
    const hash = new URLSearchParams(window.location.hash.slice(1));
    tokens.current = {
      access_token: hash.get("access_token") ?? "",
      refresh_token: hash.get("refresh_token") ?? "",
    };
    window.history.replaceState(null, "", window.location.pathname);
    if (mode !== "confirm") return;
    void fetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(tokens.current),
    })
      .then(async (response) => {
        if (!response.ok)
          throw new Error(
            "This verification link has expired. Try signing in or request another email.",
          );
        router.replace("/admin/setup");
        router.refresh();
      })
      .catch((failure) => {
        setError(failure.message);
        setPending(false);
      });
  }, [mode, router]);
  useEffect(() => {
    const visitor = mode === "signup" ? signupVisitor() : undefined;
    if (!visitor) return;
    void fetch("/api/auth/event", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ visitor }) }).catch(() => {});
  }, [mode]);
  if (sentTo)
    return (
      <div className="login-form">
        <p className="account-sent" role="status">
          We sent a link to <strong>{sentTo}</strong>. Open it and you&apos;ll go straight into your workspace.
        </p>
        <ResendVerification email={sentTo} wait={60} />
        <p className="account-hint">
          Nothing yet? Check your spam folder.{" "}
          <button type="button" onClick={() => setSentTo("")}>Wrong email?</button>
        </p>
        <p className="account-hint">
          Already have an account? <Link href="/admin/login">Sign in</Link> or <Link href="/auth/recover">reset your password</Link>.
        </p>
      </div>
    );
  return (
    <form
      className="login-form"
      onSubmit={async (event) => {
        event.preventDefault();
        setPending(true);
        setError("");
        try {
          const entered = Object.fromEntries(new FormData(event.currentTarget));
          const response = await fetch(`/api/auth/${mode}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...entered,
              ...(mode === "signup" ? { visitor: signupVisitor(), ...choice } : {}),
              ...(mode === "reset" ? tokens.current : {}),
            }),
          });
          const result = await response.json();
          if (!response.ok)
            throw new Error(result.error || "Please try again.");
          if (mode === "reset") {
            router.replace("/admin");
            router.refresh();
            return;
          }
          if (mode === "signup") {
            setFields({ name: String(entered.name), email: String(entered.email) });
            setSentTo(String(entered.email).trim());
          } else setMessage(result.message);
          setPending(false);
        } catch (failure) {
          setError(
            failure instanceof Error ? failure.message : "Please try again.",
          );
          setPending(false);
        }
      }}
    >
      {mode === "signup" && (
        <label>
          Store name
          <Input
            name="name"
            autoComplete="organization"
            defaultValue={fields.name}
            maxLength={80}
            required
            disabled={pending || !!message}
          />
        </label>
      )}
      {(mode === "signup" || mode === "recover") && (
        <label>
          Email address
          <Input
            name="email"
            type="email"
            autoComplete="email"
            defaultValue={fields.email}
            maxLength={254}
            required
            disabled={pending || !!message}
          />
        </label>
      )}
      {(mode === "signup" || mode === "reset") && (
        <label>
          {mode === "reset" ? "New password" : "Password"}
          <Input
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={128}
            required
            disabled={pending || !!message}
          />
          <span className="muted">Use at least 12 characters.</span>
        </label>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="account-message" role="status">
          {message}
        </p>
      )}
      {mode !== "confirm" && (
        <Button
          type="submit"
          className="button primary"
          disabled={pending || !!message}
        >
          {pending
            ? "Please wait…"
            : mode === "signup"
              ? "Create your workspace"
              : mode === "recover"
                ? "Send reset link"
                : "Save new password"}
        </Button>
      )}
      {mode === "confirm" && pending && (
        <p role="status">Verifying your email…</p>
      )}
      {mode === "confirm" && !pending && (
        <>
          <label>
            Email address
            <Input type="email" autoComplete="email" maxLength={254} value={linkEmail} onChange={(e) => setLinkEmail(e.target.value)} />
          </label>
          <ResendVerification email={linkEmail.trim()} />
        </>
      )}
      <Link href="/admin/login" className="account-back">
        {(mode === "recover" || mode === "reset") && (
          <ArrowLeft size={16} aria-hidden="true" />
        )}
        Back to sign in
      </Link>
    </form>
  );
}
