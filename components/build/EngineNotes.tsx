"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp, Info, AlertTriangle, Lightbulb } from "lucide-react";
import { cn } from "@/lib/utils";
import { findingText, noteCategory } from "@/lib/sizing/notes";
import type { Finding } from "@/lib/stack/types";

const ICON = {
  info:           <Info       className="h-3.5 w-3.5 text-[var(--accent-primary)] shrink-0 mt-0.5" />,
  warning:        <AlertTriangle className="h-3.5 w-3.5 text-[var(--warning)] shrink-0 mt-0.5" />,
  recommendation: <Lightbulb  className="h-3.5 w-3.5 text-[var(--success)] shrink-0 mt-0.5" />,
};

type Props = { findings: Finding[]; defaultOpen?: boolean };

export function EngineNotes({ findings, defaultOpen = false }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  if (findings.length === 0) return null;

  const warnings = findings.filter((f) => noteCategory(f) === "warning").length;

  return (
    <div className="rounded-lg border">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium hover:bg-[var(--bg-subtle)] transition-colors"
      >
        <span className="flex items-center gap-2">
          Engine notes
          <span className="rounded-full bg-[var(--bg-subtle)] px-1.5 py-0.5 text-xs tabular-nums">{findings.length}</span>
          {warnings > 0 && (
            <span className="rounded-full bg-[var(--warning)]/10 text-[var(--warning)] px-1.5 py-0.5 text-xs">
              {warnings} warning{warnings > 1 ? "s" : ""}
            </span>
          )}
        </span>
        {open ? <ChevronUp className="h-4 w-4 text-[var(--text-secondary)]" /> : <ChevronDown className="h-4 w-4 text-[var(--text-secondary)]" />}
      </button>

      {open && (
        <ul className="border-t divide-y">
          {findings.map((finding, i) => {
            const category = noteCategory(finding);
            return (
              <li key={i} className={cn("flex gap-2 px-4 py-2.5 text-xs",
                category === "warning"        && "bg-[var(--warning)]/5",
                category === "recommendation" && "bg-[var(--success)]/5",
              )}>
                {ICON[category]}
                <span className="text-[var(--text-secondary)] leading-relaxed">{findingText(finding)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
