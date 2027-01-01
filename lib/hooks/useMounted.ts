"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * false during SSR and hydration, true once running in the browser.
 * Replaces the `useEffect(() => setMounted(true), [])` pattern without an extra
 * effect-driven render (react-hooks/set-state-in-effect).
 */
export function useMounted(): boolean {
  return useSyncExternalStore(subscribe, () => true, () => false);
}
