"use client";

import { useState } from "react";
import { withoutTrailingPeriod } from "./ui-copy";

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
        setMessage(body?.error?.message ?? "Conformity could not be run");
        return;
      }
      window.location.reload();
    } catch {
      setMessage("Conformity could not be run");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button
        className="button button-primary"
        disabled={busy}
        onClick={() => void run()}
        type="button"
      >
        Run conformity
      </button>
      {message ? (
        <p className="status-text alert alert-danger">{withoutTrailingPeriod(message)}</p>
      ) : null}
    </div>
  );
}
