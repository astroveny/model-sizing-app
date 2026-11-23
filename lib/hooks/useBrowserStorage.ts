"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * UI-preference storage only (CLAUDE.md, decision D4). Project and catalog data
 * belong in SQLite.
 *
 * Every access is wrapped in try/catch: storage can throw in private windows or
 * when site data is blocked. A failed write is kept in memory for this page
 * load, so the UI still reacts (e.g. a dismissed banner stays hidden).
 */

type Area = "local" | "session";

const listeners = new Set<() => void>();
/** Values whose write to storage failed; they win over storage for this page load. */
const fallback = new Map<string, string>();

function notify() {
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  // Picks up changes made in other tabs (localStorage only fires this cross-tab).
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

function storageFor(area: Area): Storage {
  return area === "local" ? window.localStorage : window.sessionStorage;
}

export function readStorage(area: Area, key: string): string | null {
  const mem = fallback.get(`${area}:${key}`);
  if (mem !== undefined) return mem;
  try {
    return storageFor(area).getItem(key);
  } catch {
    return null;
  }
}

export function writeStorage(area: Area, key: string, value: string): void {
  try {
    storageFor(area).setItem(key, value);
    fallback.delete(`${area}:${key}`);
  } catch {
    fallback.set(`${area}:${key}`, value);
  }
  notify();
}

/**
 * Returns the stored string, `null` when the key is unset, or `undefined` during
 * SSR and hydration (value not known yet). Callers decide what "not known yet"
 * renders as, typically the same as the server output.
 */
export function useBrowserStorage(
  area: Area,
  key: string,
): [string | null | undefined, (value: string) => void] {
  const value = useSyncExternalStore<string | null | undefined>(
    subscribe,
    () => readStorage(area, key),
    () => undefined,
  );
  const set = useCallback((v: string) => writeStorage(area, key, v), [area, key]);
  return [value, set];
}
