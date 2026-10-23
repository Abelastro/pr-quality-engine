import type {
  EngineConfig,
  FileDiff,
  Finding,
  Severity,
} from "../types.js";

/** Context passed to every {@link Rule.check} invocation. */
export interface RuleContext {
  /** All files in the diff (enables cross-file heuristics). */
  files: FileDiff[];
  /** Resolved per-rule options. */
  options: Record<string, unknown>;
  /** Full engine configuration. */
  config: EngineConfig;
}

/**
 * A self-contained analysis rule.
 *
 * `check` is invoked once per {@link FileDiff} and must return findings that
 * belong to that file. Implementations should be pure and deterministic.
 */
export interface Rule {
  /** Stable identifier, also used as the config key. */
  id: string;
  defaultSeverity: Severity;
  /** Short human-readable description, surfaced in SARIF rule metadata. */
  description: string;
  check(diff: FileDiff, ctx: RuleContext): Finding[];
}

/** An ordered collection of rules keyed by id. */
export class RuleRegistry {
  private readonly rules = new Map<string, Rule>();

  /** Register a rule. Re-registering an id replaces the previous rule. */
  register(rule: Rule): this {
    this.rules.set(rule.id, rule);
    return this;
  }

  /** Register many rules at once. */
  registerAll(rules: readonly Rule[]): this {
    for (const rule of rules) this.register(rule);
    return this;
  }

  get(id: string): Rule | undefined {
    return this.rules.get(id);
  }

  has(id: string): boolean {
    return this.rules.has(id);
  }

  /** All rules in insertion order. */
  list(): Rule[] {
    return [...this.rules.values()];
  }

  ids(): string[] {
    return [...this.rules.keys()];
  }

  get size(): number {
    return this.rules.size;
  }
}

/** Resolved settings for running a single rule. */
export interface ResolvedRuleConfig {
  enabled: boolean;
  severity: Severity;
  options: Record<string, unknown>;
}

/** Merge a rule's defaults with the user-supplied engine configuration. */
export function resolveRuleConfig(
  config: EngineConfig,
  rule: Rule,
): ResolvedRuleConfig {
  const override = config.rules?.[rule.id];
  if (override === undefined) {
    return { enabled: true, severity: rule.defaultSeverity, options: {} };
  }
  if (typeof override === "boolean") {
    return { enabled: override, severity: rule.defaultSeverity, options: {} };
  }
  return {
    enabled: override.enabled !== false,
    severity: override.severity ?? rule.defaultSeverity,
    options: override.options ?? {},
  };
}

/** Read a numeric option with a fallback. */
export function numberOption(
  options: Record<string, unknown>,
  key: string,
  fallback: number,
): number {
  const value = options[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** Convenience factory that fills in rule id and severity defaults. */
export function finding(
  rule: Rule,
  partial: Omit<Finding, "ruleId" | "severity"> & { severity?: Severity },
): Finding {
  const result: Finding = {
    ruleId: rule.id,
    severity: partial.severity ?? rule.defaultSeverity,
    message: partial.message,
    file: partial.file,
    line: partial.line,
  };
  if (partial.evidence !== undefined) result.evidence = partial.evidence;
  if (partial.suggestion !== undefined) result.suggestion = partial.suggestion;
  if (partial.meta !== undefined) result.meta = partial.meta;
  return result;
}

/** Count leading whitespace columns (tabs count as one column). */
export function indentationDepth(content: string): number {
  let depth = 0;
  for (const char of content) {
    if (char === " ") depth += 1;
    else if (char === "\t") depth += 1;
    else break;
  }
  return depth;
}
