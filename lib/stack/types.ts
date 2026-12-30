// Ref: PRD §5.1 (Finding, TierStatus), §7.10 (validation catalog)

/** AI-platform stack tiers, plus checks that span tiers. */
export type TierId =
  | "tier0" | "tier1" | "tier2" | "tier3"
  | "tier4" | "tier5" | "tier6" | "tier7"
  | "cross_cutting";

export type TierStatus = "in-scope" | "managed-externally" | "not-used";

export type FindingSeverity = "pass" | "info" | "warn" | "fail" | "skipped" | "insufficient-data";

export type Finding = {
  ruleId: string;
  tier: TierId;
  severity: FindingSeverity;
  message: string;
  evidence?: Record<string, number | string>;
  /** What to do about it. Shown after the message. */
  fix?: string;
  /** docs/sizing-math.md [n] or an external source. */
  ref?: string;
};

/**
 * One validation check. `Inputs` is what it can read; a runner reports
 * "insufficient-data" instead of calling `evaluate` when a `requires` key is missing.
 */
export type Rule<Inputs extends object = Record<string, unknown>> = {
  id: string;
  tier: TierId;
  requires: readonly (keyof Inputs & string)[];
  ref?: string;
  /** Pure: no I/O, no randomness. */
  evaluate: (inputs: Inputs) => Pick<Finding, "severity" | "message" | "evidence" | "fix">;
};
