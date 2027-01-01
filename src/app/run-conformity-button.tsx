"use client";

import { useState } from "react";

export function RunConformityButton() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/v1/conformity/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!response.ok) {
        const body = await response.json();
        setMessage(body?.error?.message ?? "Conformity could not be run.");
        return;
      }
      window.location.reload();
    } catch {
      setMessage("Conformity could not be run.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3">
      <button
        className="rounded-lg bg-emerald-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
        disabled={busy}
        onClick={() => void run()}
        type="button"
      >
        Run conformity
      </button>
      {message ? <p className="mt-2 text-sm text-red-900">{message}</p> : null}
    </div>
  );
}
