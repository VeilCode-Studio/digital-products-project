"use client";
import { useEffect, useState } from "react";

/** Sends the verification link again. `wait` starts the cooldown when one has only just gone out. */
export function ResendVerification({ email, wait = 0 }: { email: string; wait?: number }) {
  const [left, setLeft] = useState(wait);
  const [pending, setPending] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => {
    if (left <= 0) return;
    const timer = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);
  async function send() {
    setPending(true);
    setNote("");
    try {
      const response = await fetch("/api/auth/resend", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Please try again.");
      setNote(result.message);
      setLeft(60);
    } catch (error) {
      setNote(error instanceof Error ? error.message : "Please try again.");
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="account-resend">
      <button type="button" className="button secondary" onClick={send} disabled={pending || left > 0 || !email.includes("@")}>
        {pending ? "Sending…" : left > 0 ? `Resend in ${left}s` : "Resend the link"}
      </button>
      {note && <p role="status">{note}</p>}
    </div>
  );
}
