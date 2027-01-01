import { describe, it, expect } from "vitest";
import { computeSizing } from "@/lib/sizing/index";
import { toSizingInput } from "@/lib/sizing/input";
import { findingText, noteCategory } from "@/lib/sizing/notes";
import fixtures from "@/tests/fixtures/sample-projects.json";
import type { DiscoveryState, DeploymentPattern } from "@/lib/store";
import type { Finding } from "@/lib/stack/types";
import { seedCatalog } from "@/tests/helpers/seed-catalog";

const catalog = seedCatalog();
const results = (fixtures as unknown as { name: string; deploymentPattern: DeploymentPattern; discovery: DiscoveryState }[])
  .map((f) => [f.name, computeSizing(toSizingInput(f.discovery, f.deploymentPattern, catalog)!, catalog)] as const);

describe("engine findings (P14.7)", () => {
  it.each(results)("%s: findings carry the same text and category as the notes", (_name, r) => {
    const parsed = r.notes.map((n) => {
      const m = /^\[(INFO|WARNING|RECOMMENDATION)\] ([\s\S]*)$/.exec(n);
      return { category: m ? m[1].toLowerCase() : "info", text: m ? m[2] : n };
    });
    expect(r.findings.map((f) => ({ category: noteCategory(f), text: findingText(f) }))).toEqual(parsed);
    expect(r.findings.every((f) => f.ruleId.startsWith("sizing."))).toBe(true);
  });

  it("reports a missed latency target as a warning with a fix", () => {
    const missed = results.flatMap(([, r]) => r.findings).filter((f) => f.ruleId === "sizing.latency-target" && f.severity === "warn");
    expect(missed.length).toBeGreaterThan(0);
    expect(missed.every((f) => f.tier === "tier5" && f.fix?.startsWith("Consider increasing TP"))).toBe(true);
  });

  it("maps severities to the three note categories", () => {
    const f = (severity: Finding["severity"], fix?: string): Finding => ({ ruleId: "x", tier: "tier5", severity, message: "m", fix });
    expect(noteCategory(f("warn", "do it"))).toBe("warning");
    expect(noteCategory(f("fail"))).toBe("warning");
    expect(noteCategory(f("info", "do it"))).toBe("recommendation");
    expect(noteCategory(f("info"))).toBe("info");
  });
});
