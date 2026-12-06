import { useMemo } from "react";
import { useProjectStore } from "@/lib/store";
import { computeSizing } from "@/lib/sizing/index";
import { useCatalog } from "@/lib/catalogs/client";
import type { SizingInput, SizingEngineResult } from "@/lib/sizing/types";
import { toSizingInput } from "@/lib/sizing/input";

export type BuildDerivedResult = SizingEngineResult & { input: SizingInput };

export function useBuildDerived(): BuildDerivedResult | null {
  const discovery = useProjectStore((s) => s.activeProject?.discovery);
  const deploymentPattern = useProjectStore((s) => s.activeProject?.deploymentPattern);
  const catalog = useCatalog();

  return useMemo(() => {
    if (!discovery || !deploymentPattern || !catalog) return null;
    const input = toSizingInput(discovery, deploymentPattern, catalog);
    if (!input) return null;
    const result = computeSizing(input, catalog);
    return { ...result, input };
  }, [discovery, deploymentPattern, catalog]);
}
