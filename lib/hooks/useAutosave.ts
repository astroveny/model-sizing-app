"use client";

import { useEffect, useRef, useState } from "react";
import { useProjectStore } from "@/lib/store";
import { saveProjectAction } from "@/lib/actions/projects";

export type SaveStatus = "idle" | "pending" | "saving" | "saved" | "error";

export interface AutosaveState {
  status: SaveStatus;
  savedAt: Date | null;
}

const DEBOUNCE_MS = 500;

export function useAutosave(): AutosaveState {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [status, setStatus] = useState<SaveStatus>("idle");
  const [savedAt, setSavedAt] = useState<Date | null>(null);

  useEffect(() => {
    // Subscribe to the store instead of reacting to a render-time value, so the
    // status updates happen in a store callback, not synchronously in the effect.
    const unsubscribe = useProjectStore.subscribe((state, prev) => {
      const project = state.activeProject;
      if (!project || project === prev.activeProject) return;
      // Only edits to the project already open are saved. Loading a project
      // (null → project, or switching id) is not an edit.
      if (prev.activeProject?.id !== project.id) return;

      setStatus("pending");
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        setStatus("saving");
        saveProjectAction(project)
          .then(() => {
            setSavedAt(new Date());
            setStatus("saved");
          })
          .catch(() => {
            setStatus("error");
          });
      }, DEBOUNCE_MS);
    });

    return () => {
      unsubscribe();
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return { status, savedAt };
}
