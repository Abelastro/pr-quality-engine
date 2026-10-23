import type { FileDiff, Finding } from "../types.js";
import { finding, type Rule } from "./base.js";
import { scanTestBlocks } from "./testSmells.js";

const WEAK_NAME =
  /^(?:test\d*|spec\d*|it\d*|check\w*|should work\.?|works?|foo|bar|baz|asdf|qwerty|temp|tmp|todo|fixme|xxx|abc|123|test case\.?|does the thing\.?)$/i;

const DESCRIBE_PATTERN = /^\s*(?:describe|context|suite)\s*\(|@Nested|^\s*class\s+\w+Test/;

/** True when a test name is too weak to communicate intent. */
export function isWeakTestName(name: string): boolean {
  const trimmed = name.trim();
  if (trimmed.length === 0) return true;
  if (trimmed.length < 4) return true;
  if (WEAK_NAME.test(trimmed)) return true;
  if (/^[a-z]\d*$/i.test(trimmed) && trimmed.length <= 3) return true;
  return false;
}

/** Rule: vague test names that do not describe behavior. */
export const weakTestNameRule: Rule = {
  id: "test-weak-name",
  defaultSeverity: "minor",
  description: "Detects test names that do not describe expected behavior.",
  check(diff: FileDiff): Finding[] {
    if (!diff.isTestFile) return [];
    const out: Finding[] = [];
    for (const block of scanTestBlocks(diff)) {
      if (!isWeakTestName(block.name)) continue;
      out.push(
        finding(this, {
          message: `Weak test name "${block.name || "(empty)"}" does not describe behavior.`,
          file: diff.path,
          line: block.line,
          evidence: block.lines[0]?.content.trim(),
          suggestion: 'Name the behavior, e.g. "returns 404 when the user is missing".',
        }),
      );
    }
    return out;
  },
};

/** Rule: test files with cases but no describing grouping. */
export const missingDescribeRule: Rule = {
  id: "test-missing-describe",
  defaultSeverity: "minor",
  description: "Flags test files that define cases without a describe/suite block.",
  check(diff: FileDiff): Finding[] {
    if (!diff.isTestFile) return [];
    const blocks = scanTestBlocks(diff);
    if (blocks.length < 2) return [];
    const hasDescribe = diff.hunks.some((hunk) =>
      hunk.lines.some((line) => line.type !== "del" && DESCRIBE_PATTERN.test(line.content)),
    );
    if (hasDescribe) return [];
    const first = blocks[0];
    if (!first) return [];
    return [
      finding(this, {
        message: `${blocks.length} tests are defined without a describe/suite block.`,
        file: diff.path,
        line: first.line,
        evidence: first.lines[0]?.content.trim(),
        suggestion: "Group related tests under a describe block for readability.",
      }),
    ];
  },
};

/** All naming rules, in reporting order. */
export const namingRules: readonly Rule[] = [weakTestNameRule, missingDescribeRule];
