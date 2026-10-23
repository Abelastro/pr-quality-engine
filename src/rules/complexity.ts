import { addedLines } from "../analyzer/diff.js";
import type { DiffLine, FileDiff, Finding } from "../types.js";
import { finding, indentationDepth, numberOption, type Rule } from "./base.js";

const BRANCH_PATTERN =
  /\b(?:if|else\s+if|for|while|case|catch|switch|elif)\b|&&|\|\||\?\?|\?\.|(?<![=!<>])\?(?![?.])/g;

function countBranches(lines: readonly DiffLine[]): number {
  let count = 0;
  for (const line of lines) {
    const matches = line.content.match(BRANCH_PATTERN);
    if (matches) count += matches.length;
  }
  return count;
}

/** Longest run of consecutive added lines within a single hunk. */
function longestRun(hunks: FileDiff["hunks"]): { length: number; first: DiffLine | null } {
  let best = 0;
  let bestFirst: DiffLine | null = null;
  for (const hunk of hunks) {
    let run = 0;
    let first: DiffLine | null = null;
    for (const line of hunk.lines) {
      if (line.type === "add") {
        if (run === 0) first = line;
        run += 1;
        if (run > best) {
          best = run;
          bestFirst = first;
        }
      } else {
        run = 0;
      }
    }
  }
  return { length: best, first: bestFirst };
}

/** Rule: a large contiguous added block likely represents a long function. */
export const longFunctionRule: Rule = {
  id: "complexity-long-function",
  defaultSeverity: "minor",
  description: "Flags large contiguous functions/blocks introduced by the change.",
  check(diff: FileDiff, ctx): Finding[] {
    if (diff.isTestFile || diff.isDeleted) return [];
    const max = numberOption(ctx.options, "maxFunctionLines", 40);
    const run = longestRun(diff.hunks);
    if (run.length < max) return [];
    return [
      finding(this, {
        message: `Large change block of ${run.length} lines may indicate a long function.`,
        file: diff.path,
        line: run.first?.newLineNumber ?? 0,
        evidence: run.first?.content.trim(),
        suggestion: "Extract smaller functions with a single responsibility.",
        meta: { length: run.length, threshold: max },
      }),
    ];
  },
};

/** Rule: deeply nested added code, measured by indentation depth. */
export const deepNestingRule: Rule = {
  id: "complexity-deep-nesting",
  defaultSeverity: "minor",
  description: "Flags deeply nested code introduced by the change.",
  check(diff: FileDiff, ctx): Finding[] {
    if (diff.isTestFile || diff.isDeleted) return [];
    const max = numberOption(ctx.options, "maxNesting", 5);
    let deepest: DiffLine | null = null;
    let depth = 0;
    for (const line of addedLines(diff)) {
      if (line.content.trim().length === 0) continue;
      const current = indentationDepth(line.content);
      if (current > depth) {
        depth = current;
        deepest = line;
      }
    }
    if (depth < max || !deepest) return [];
    return [
      finding(this, {
        message: `Code nested ${depth} levels deep exceeds the limit of ${max}.`,
        file: diff.path,
        line: deepest.newLineNumber ?? 0,
        evidence: deepest.content.trim(),
        suggestion: "Use early returns or extract helper functions to flatten nesting.",
        meta: { depth, threshold: max },
      }),
    ];
  },
};

/** Rule: a high number of added branch points. */
export const highBranchRule: Rule = {
  id: "complexity-high-branch",
  defaultSeverity: "minor",
  description: "Flags functions/blocks with a high number of added branches.",
  check(diff: FileDiff, ctx): Finding[] {
    if (diff.isTestFile || diff.isDeleted) return [];
    const max = numberOption(ctx.options, "maxBranches", 15);
    const lines = addedLines(diff);
    const branches = countBranches(lines);
    if (branches < max) return [];
    const first = lines[0];
    return [
      finding(this, {
        message: `Added ${branches} branch points, exceeding the limit of ${max}.`,
        file: diff.path,
        line: first?.newLineNumber ?? 0,
        evidence: first?.content.trim(),
        suggestion: "Reduce branching and decentralize decision logic.",
        meta: { branches, threshold: max },
      }),
    ];
  },
};

/** All complexity rules, in reporting order. */
export const complexityRules: readonly Rule[] = [
  longFunctionRule,
  deepNestingRule,
  highBranchRule,
];
