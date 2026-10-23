import { addedLines } from "../analyzer/diff.js";
import type { FileDiff, Finding } from "../types.js";
import { finding, numberOption, type Rule } from "./base.js";

const TRIVIAL_SOURCE =
  /^\s*(?:(?:\/\/|#).*|\/\*.*?\*\/|\*.*|import\b.*|from\b.*|export\s+(?:type|interface)\b.*)?\s*$/;

/** Count added source lines that are not blank or comment-only. */
function substantiveAdditions(file: FileDiff): number {
  let count = 0;
  for (const line of addedLines(file)) {
    if (TRIVIAL_SOURCE.test(line.content)) continue;
    count += 1;
  }
  return count;
}

/** Count added lines in test files that look like assertions or test bodies. */
function testChangeLines(files: readonly FileDiff[]): number {
  let count = 0;
  for (const file of files) {
    if (!file.isTestFile) continue;
    for (const line of addedLines(file)) {
      if (TRIVIAL_SOURCE.test(line.content)) continue;
      count += 1;
    }
  }
  return count;
}

/**
 * Rule: source changes that ship without accompanying test changes.
 *
 * This is a coarse heuristic operating on the diff as a whole: any non-test
 * file with substantive additions is flagged when the diff introduces no test
 * additions at all, or when the test-to-source ratio falls below the
 * configurable `minimumRatio` (default 0, i.e. only the absolute-zero case).
 */
export const coverageDeltaRule: Rule = {
  id: "untested-change",
  defaultSeverity: "major",
  description: "Flags non-test changes that are not accompanied by new tests.",
  check(diff: FileDiff, ctx): Finding[] {
    if (diff.isTestFile || diff.isDeleted) return [];
    const sourceLines = substantiveAdditions(diff);
    if (sourceLines === 0) return [];

    const testLines = testChangeLines(ctx.files);
    const minimumRatio = numberOption(ctx.options, "minimumRatio", 0);
    if (testLines > 0 && (sourceLines === 0 || testLines / sourceLines >= minimumRatio)) {
      return [];
    }

    const first = addedLines(diff)[0];
    const detail =
      testLines === 0
        ? "no test changes were found in this diff"
        : `only ${testLines} test line(s) for ${sourceLines} source line(s)`;

    return [
      finding(this, {
        message: `Untested change: ${sourceLines} substantive source line(s) changed, ${detail}.`,
        file: diff.path,
        line: first?.newLineNumber ?? 0,
        evidence: first?.content.trim(),
        suggestion: "Add or update tests covering the new behavior.",
        meta: { sourceLines, testLines },
      }),
    ];
  },
};
