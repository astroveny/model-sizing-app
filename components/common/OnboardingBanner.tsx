"use client";

import { useBrowserStorage } from "@/lib/hooks/useBrowserStorage";
import Link from "next/link";
import { X, BookOpen } from "lucide-react";

const STORAGE_KEY = "ml-sizer:onboarded";

export function OnboardingBanner() {
  // Hidden during SSR/hydration (undefined); shown only once we know the key is unset.
  const [onboarded, setOnboarded] = useBrowserStorage("local", STORAGE_KEY);
  const visible = onboarded === null || onboarded === "";

  function dismiss() {
    setOnboarded("1");
  }

  if (!visible) return null;

  return (
    <div className="flex items-start gap-3 rounded-lg border border-[var(--accent-primary)]/30 bg-[var(--accent-primary)]/5 px-4 py-3 text-sm">
      <BookOpen className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
      <p className="flex-1 text-[var(--text-secondary)]">
        New here?{" "}
        <Link
          href="/onboarding"
          className="font-medium text-[var(--accent-primary)] hover:text-[var(--accent-hover)] underline underline-offset-2"
        >
          Learn how this tool works
        </Link>{" "}
        before creating your first project.
      </p>
      <button
        onClick={dismiss}
        aria-label="Dismiss"
        className="mt-0.5 shrink-0 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
