/**
 * pr-quality-engine — public API surface.
 *
 * A deterministic, offline engine that analyzes a unified diff for code-quality
 * and (primarily) test-quality issues. Usable as a library, a CLI, and a GitHub
 * PR-comment payload builder. It performs no network access.
 */

export {
  SEVERITY_ORDER,
  SEVERITY_WEIGHTS,
  computeScore,
  emptySeverityCounts,
  meetsSeverity,
  severityRank,
  type AnalysisReport,
  type DiffLine,
  type EngineConfig,
  type FileDiff,
  type Finding,
  type Hunk,
  type ReportSummary,
  type RuleConfig,
  type Severity,
} from "./types.js";

export {
  addedLines,
  allLines,
  isTestPath,
  parseDiff,
  removedLines,
} from "./analyzer/diff.js";

export {
  analyzeDiff,
  analyzeFiles,
  Analyzer,
  countAtOrAbove,
  createDefaultRegistry,
  ENGINE_VERSION,
} from "./analyzer/engine.js";

export {
  finding,
  indentationDepth,
  numberOption,
  resolveRuleConfig,
  RuleRegistry,
  type ResolvedRuleConfig,
  type Rule,
  type RuleContext,
} from "./rules/base.js";

export {
  emptyCatchRule,
  hasAssertion,
  hasSnapshot,
  isTestDeclaration,
  noAssertionRule,
  parseTestHeader,
  scanTestBlocks,
  skippedTestRule,
  sleepWaitRule,
  snapshotOnlyRule,
  tautologyRule,
  testSmellRules,
  todoTestRule,
  type TestBlock,
} from "./rules/testSmells.js";

export { coverageDeltaRule } from "./rules/coverageDelta.js";
export {
  complexityRules,
  deepNestingRule,
  highBranchRule,
  longFunctionRule,
} from "./rules/complexity.js";
export {
  commandInjectionRule,
  evalRule,
  hardcodedSecretRule,
  securityRules,
  sqlInjectionRule,
} from "./rules/security.js";
export {
  isWeakTestName,
  missingDescribeRule,
  namingRules,
  weakTestNameRule,
} from "./rules/naming.js";

export { renderMarkdown } from "./report/renderer.js";
export {
  renderSarif,
  renderSarifString,
  severityToSarifLevel,
  type SarifLevel,
  type SarifLog,
  type SarifResult,
  type SarifRule,
  type SarifRun,
} from "./report/sarif.js";

export {
  buildPrComment,
  type PrCommentOptions,
  type PrCommentPayload,
} from "./github/comment.js";

export { parseArgs, runCli, type CliIO, type OutputFormat, type ParsedArgs } from "./cli.js";
