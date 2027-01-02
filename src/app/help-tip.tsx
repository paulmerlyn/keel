"use client";

import { useId, useState, type KeyboardEvent } from "react";
import { HELP_TIPS, type HelpTipTopic } from "./glossary";

export function HelpTip({ label, topic }: { label: string; topic: HelpTipTopic }) {
  const id = useId();
  const [open, setOpen] = useState(false);

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    setOpen(false);
  }

  return (
    <span className="help-tip">
      <button
        aria-describedby={id}
        aria-expanded={open}
        aria-label={`Help: ${label}`}
        className="help-tip-button"
        onBlur={() => setOpen(false)}
        onClick={() => setOpen(true)}
        onFocus={() => setOpen(true)}
        onKeyDown={handleKeyDown}
        type="button"
      >
        ?
      </button>
      <span className="help-tip-popup" hidden={!open} id={id} role="tooltip">
        {HELP_TIPS[topic]}
      </span>
    </span>
  );
}
