import {
  computeScore,
  emptySeverityCounts,
  severityRank,
  type AnalysisReport,
  type EngineConfig,
  type FileDiff,
  type Finding,
  type ReportSummary,
  type Severity,
} from "../types.js";
import { parseDiff } from "./diff.js";
import {
  resolveRuleConfig,
  RuleRegistry,
  type Rule,
  type RuleContext,
} from "../rules/base.js";
import { testSmellRules } from "../rules/testSmells.js";
import { coverageDeltaRule } from "../rules/coverageDelta.js";
import { complexityRules } from "../rules/complexity.js";
import { securityRules } from "../rules/security.js";
import { namingRules } from "../rules/naming.js";

/** Engine version, embedded into reports and SARIF output. */
export const ENGINE_VERSION = "1.0.0";

/** Build a registry containing every built-in rule. */
export function createDefaultRegistry(): RuleRegistry {
  return new RuleRegistry().registerAll([
    ...testSmellRules,
    coverageDeltaRule,
    ...complexityRules,
    ...securityRules,
    ...namingRules,
  ]);
}

function dedupe(findings: readonly Finding[]): Finding[] {
  const seen = new Set<string>();
  const out: Finding[] = [];
  for (const item of findings) {
    const key = `${item.ruleId}::${item.file}::${item.line}::${item.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function sortFindings(findings: readonly Finding[]): Finding[] {
  return [...findings].sort((a, b) => {
    const bySeverity = severityRank(b.severity) - severityRank(a.severity);
    if (bySeverity !== 0) return bySeverity;
    if (a.file !== b.file) return a.file < b.file ? -1 : 1;
    if (a.line !== b.line) return a.line - b.line;
    if (a.ruleId !== b.ruleId) return a.ruleId < b.ruleId ? -1 : 1;
    return a.message < b.message ? -1 : a.message > b.message ? 1 : 0;
  });
}

function summarize(files: readonly FileDiff[], findings: readonly Finding[]): ReportSummary {
  const bySeverity = emptySeverityCounts();
  const filesWithFindings = new Set<string>();
  for (const item of findings) {
    bySeverity[item.severity] += 1;
    filesWithFindings.add(item.file);
  }
  return {
    filesAnalyzed: files.length,
    filesWithFindings: filesWithFindings.size,
    totalFindings: findings.length,
    bySeverity,
    score: computeScore(findings),
  };
}

/**
 * Orchestrates rules over a diff: runs each enabled rule per file, applies
 * severity overrides, deduplicates, sorts by severity, and produces an
 * {@link AnalysisReport}.
 */
export class Analyzer {
  private readonly registry: RuleRegistry;
  private readonly config: EngineConfig;

  constructor(registry: RuleRegistry = createDefaultRegistry(), config: EngineConfig = {}) {
    this.registry = registry;
    this.config = config;
  }

  /** Parse and analyze a unified diff string. */
  analyzeDiff(input: string): AnalysisReport {
    return this.analyzeFiles(parseDiff(input));
  }

  /** Analyze an already-parsed list of file diffs. */
  analyzeFiles(files: readonly FileDiff[]): AnalysisReport {
    const raw: Finding[] = [];

    for (const rule of this.registry.list()) {
      const resolved = resolveRuleConfig(this.config, rule);
      if (!resolved.enabled) continue;
      const ctx: RuleContext = { files: [...files], options: resolved.options, config: this.config };
      for (const file of files) {
        const results = rule.check(file, ctx);
        for (const item of results) {
          raw.push({
            ...item,
            ruleId: item.ruleId || rule.id,
            severity: resolved.severity,
          });
        }
      }
    }

    const findings = sortFindings(dedupe(raw));
    return {
      findings,
      summary: summarize(files, findings),
      engineVersion: ENGINE_VERSION,
    };
  }
}

/** Convenience helper: analyze a diff string with the default registry. */
export function analyzeDiff(input: string, config: EngineConfig = {}): AnalysisReport {
  return new Analyzer(undefined, config).analyzeDiff(input);
}

/** Convenience helper: analyze parsed file diffs with the default registry. */
export function analyzeFiles(files: readonly FileDiff[], config: EngineConfig = {}): AnalysisReport {
  return new Analyzer(undefined, config).analyzeFiles(files);
}

/** Count findings at or above a severity threshold. */
export function countAtOrAbove(findings: readonly Finding[], threshold: Severity): number {
  const rank = severityRank(threshold);
  return findings.filter((item) => severityRank(item.severity) >= rank).length;
}
