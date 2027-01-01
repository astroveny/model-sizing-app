/**
 * Builds a CatalogSnapshot from data/seed/*.seed.json, without the DB.
 * Mirrors lib/catalogs/adapters.ts (seed rows → engine types) and the
 * resolveServer rules in lib/catalogs/client.ts, so engine tests see the
 * same catalog a fresh install would.
 */

import fs from "fs";
import path from "path";
import type { Gpu, Server, ModelCatalogEntry } from "@/lib/sizing/types";
import type { CatalogSnapshot } from "@/lib/sizing/catalog";

const SEED_DIR = path.join(__dirname, "..", "..", "data", "seed");

function readSeed<T>(file: string): T {
  return JSON.parse(fs.readFileSync(path.join(SEED_DIR, file), "utf-8")) as T;
}

type SeedServer = {
  id: string;
  vendor?: string;
  model?: string;
  rack_units?: number;
  tdp_watts?: number;
  notes?: string;
  gpu_configs: { gpu_id: string; gpu_count: number; is_default?: number; list_price_usd?: number | null }[];
};

export function seedCatalog(): CatalogSnapshot {
  const gpus = readSeed<{ gpus: Gpu[] }>("gpus.seed.json").gpus.map((g) => ({
    ...g,
    supported_features: g.supported_features ?? [],
  }));

  const servers: Server[] = readSeed<{ servers: SeedServer[] }>("servers.seed.json").servers.map((s) => {
    const def = s.gpu_configs.find((c) => c.is_default) ?? s.gpu_configs[0];
    return {
      id: s.id,
      vendor: s.vendor ?? "",
      model: s.model ?? "",
      max_gpus: s.gpu_configs.reduce((m, c) => Math.max(m, c.gpu_count), 0),
      supported_gpu_ids: [...new Set(s.gpu_configs.map((c) => c.gpu_id))],
      rack_units: s.rack_units ?? 0,
      tdp_watts: s.tdp_watts ?? 0,
      list_price_usd: def?.list_price_usd ?? undefined,
      notes: s.notes,
    };
  });

  const modelCatalog = readSeed<{ models: ModelCatalogEntry[] }>("models.seed.json").models;

  return {
    modelCatalog,
    getGpuById: (id) => gpus.find((g) => g.id === id),
    getBestServer: (gpuId) => servers.find((s) => s.supported_gpu_ids.includes(gpuId)),
    resolveServer: (gpuId, preferred) => {
      if (preferred) {
        const s = servers.find((sv) => sv.id === preferred);
        if (s) {
          if (s.supported_gpu_ids.includes(gpuId)) return { server: s, incompatibilityNote: null };
          const auto = servers.find((sv) => sv.supported_gpu_ids.includes(gpuId));
          return {
            server: auto,
            incompatibilityNote: `Preferred server "${s.model}" doesn't support ${gpuId}; auto-selected "${auto?.model ?? "unknown"}" instead.`,
          };
        }
      }
      return { server: servers.find((s) => s.supported_gpu_ids.includes(gpuId)), incompatibilityNote: null };
    },
  };
}
