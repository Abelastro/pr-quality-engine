/**
 * Core domain types for the PR Quality Engine.
 *
 * The engine is intentionally dependency-free and deterministic: parsing and
 * analysis are pure functions over a unified diff string. No network access is
 * performed anywhere in this package.
 */

/** Ordered severity levels, from least to most severe. */
export type Severity = "info" | "minor" | "major" | "critical";

/** Ordered list of severities, ascending. Useful for comparisons and reporting. */
export const SEVERITY_ORDER: readonly Severity[] = [
  "info",
  "minor",
  "major",
  "critical",
] as const;

/** Numeric rank of a severity (higher is more severe). */
export function severityRank(severity: Severity): number {
  const index = SEVERITY_ORDER.indexOf(severity);
  return index === -1 ? 0 : index;
}

/** True when `severity` is at or above `threshold`. */
export function meetsSeverity(severity: Severity, threshold: Severity): boolean {
  return severityRank(severity) >= severityRank(threshold);
}

/** A single line inside a diff hunk. */
export interface DiffLine {
  /** Whether the line was added, removed, or is unchanged context. */
  type: "add" | "del" | "context";
  /** The line content, without the leading `+`, `-`, or space marker. */
  content: string;
  /** 1-based line number in the pre-image, or `null` for added lines. */
  oldLineNumber: number | null;
  /** 1-based line number in the post-image, or `null` for removed lines. */
  newLineNumber: number | null;
}

/** A contiguous `@@ ... @@` hunk belonging to a single file. */
export interface Hunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  /** Optional hunk heading text after the closing `@@`. */
  heading: string;
  lines: DiffLine[];
}

/** A parsed representation of one file's changes within a diff. */
export interface FileDiff {
  /** Post-image path (the new path). */
  path: string;
  /** Pre-image path. Equal to `path` for non-renames. */
  oldPath: string;
  isNew: boolean;
  isDeleted: boolean;
  isRenamed: boolean;
  isBinary: boolean;
  /** Whether the path looks like a test file (see {@link isTestPath}). */
  isTestFile: boolean;
  hunks: Hunk[];
  additions: number;
  deletions: number;
}

/** A single issue discovered by a rule. */
export interface Finding {
  /** Identifier of the rule that produced the finding. */
  ruleId: string;
  severity: Severity;
  /** Human-readable description of the problem. */
  message: string;
  /** File the finding applies to. */
  file: string;
  /** 1-based line in the post-image, or `0` when unknown/not line-specific. */
  line: number;
  /** The offending source text, when available. */
  evidence?: string;
  /** Suggested remediation. */
  suggestion?: string;
  /** Rule-specific structured data. */
  meta?: Record<string, unknown>;
}

/** Configuration for a single rule. */
export interface RuleConfig {
  enabled?: boolean;
  severity?: Severity;
  options?: Record<string, unknown>;
}

/** Top-level engine configuration. */
export interface EngineConfig {
  /** Per-rule config keyed by rule id. Boolean shorthand toggles `enabled`. */
  rules?: Record<string, RuleConfig | boolean>;
  /** Findings at or above this severity cause the CLI to exit non-zero. */
  failSeverity?: Severity;
  /** Optional concurrency/limits reserved for future use. */
  metadata?: Record<string, unknown>;
}

/** Aggregate counts accompanying an {@link AnalysisReport}. */
export interface ReportSummary {
  filesAnalyzed: number;
  filesWithFindings: number;
  totalFindings: number;
  /** Count per severity, always containing every severity (possibly zero). */
  bySeverity: Record<Severity, number>;
  /** Health score in the range 0..100 (100 is clean). */
  score: number;
}

/** The complete result of analyzing a diff. */
export interface AnalysisReport {
  findings: Finding[];
  summary: ReportSummary;
  /** Version of the engine that produced the report. */
  engineVersion: string;
}

/** Severity penalty weights used when computing the health score. */
export const SEVERITY_WEIGHTS: Record<Severity, number> = {
  info: 1,
  minor: 4,
  major: 10,
  critical: 20,
};

/** Compute a clamped health score for a set of findings (100 is clean). */
export function computeScore(findings: readonly Finding[]): number {
  let penalty = 0;
  for (const finding of findings) {
    penalty += SEVERITY_WEIGHTS[finding.severity];
  }
  const score = 100 - penalty;
  return Math.max(0, Math.min(100, score));
}

/** Build a zero-filled per-severity count map. */
export function emptySeverityCounts(): Record<Severity, number> {
  return { info: 0, minor: 0, major: 0, critical: 0 };
}
