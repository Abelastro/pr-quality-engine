import { addedLines } from "../analyzer/diff.js";
import type { DiffLine, FileDiff } from "../types.js";
import { finding, type Rule } from "./base.js";

/**
 * A logical test case reconstructed from the added lines of a diff.
 *
 * Because a diff does not include the full file, blocks are approximated by
 * grouping added lines between consecutive test declarations.
 */
export interface TestBlock {
  /** Extracted test name ("" when it could not be determined). */
  name: string;
  /** 1-based new-file line of the declaration, or 0 if unknown. */
  line: number;
  /** Header line plus all added body lines until the next declaration. */
  lines: DiffLine[];
}

const JS_TEST_HEADER =
  /^\s*(?:it|test)(?:\.(?:skip|only|each|todo|concurrent|failing|sequential|skipIf|runIf|todoIf))?\s*\(\s*(['"`])([^'"`]*)\1/;
const PY_TEST_HEADER = /^\s*def\s+(test_\w+)/;
const GO_TEST_HEADER = /^\s*func\s+(Test\w+)/;

/** Extract a test name from an added line, or `null` if it is not a test header. */
export function parseTestHeader(content: string): string | null {
  const js = JS_TEST_HEADER.exec(content);
  if (js) return js[2] ?? "";
  if (/^\s*(?:it|test)\s*\(/.test(content)) return "";
  const py = PY_TEST_HEADER.exec(content);
  if (py) return py[1] ?? "";
  const go = GO_TEST_HEADER.exec(content);
  if (go) return go[1] ?? "";
  return null;
}

/** True when a line declares a test (as opposed to a `describe` block). */
export function isTestDeclaration(content: string): boolean {
  return parseTestHeader(content) !== null;
}

const ASSERTION_PATTERNS: readonly RegExp[] = [
  /\bexpect\s*\(/,
  /\bassert\b/,
  /\bAssert\./,
  /\bchai\b/,
  /\bshould\b/,
  /\.should\b/,
  /\brequire\.(?:NoError|Equal|True|False|Nil|NotNil|Error)\b/,
  /\bt\.(?:Error|Fatal|Errorf|Fatalf|Fail|FailNow)\b/,
  /\bverify\s*\(/,
  /\bself\.assert\w+/,
  /\bpytest\.raises\b/,
  /\btestify\b/,
];

const SNAPSHOT_PATTERNS: readonly RegExp[] = [
  /toMatchSnapshot/,
  /toMatchInlineSnapshot/,
  /matchSnapshot/,
  /toMatchFileSnapshot/,
];

/** True when any line in `lines` matches one of `patterns`. */
function contains(lines: readonly DiffLine[], patterns: readonly RegExp[]): boolean {
  for (const line of lines) {
    for (const pattern of patterns) {
      if (pattern.test(line.content)) return true;
    }
  }
  return false;
}

/** True when the given added lines contain at least one assertion. */
export function hasAssertion(lines: readonly DiffLine[]): boolean {
  return contains(lines, ASSERTION_PATTERNS);
}

/** True when the given added lines contain a snapshot matcher. */
export function hasSnapshot(lines: readonly DiffLine[]): boolean {
  return contains(lines, SNAPSHOT_PATTERNS);
}

/** Test headers that legitimately have no body assertion. */
const BODYLESS_HEADER = /(?:\.skip|\.todo|\.only)\s*\(|\bxit\s*\(|\bxdescribe\s*\(|\bfit\s*\(|@Ignore|@Disabled/;

/**
 * Reconstruct approximate test blocks from a file's added lines.
 *
 * A new block starts at every test declaration and absorbs added lines until
 * the next declaration.
 */
export function scanTestBlocks(file: FileDiff): TestBlock[] {
  const blocks: TestBlock[] = [];
  let current: TestBlock | null = null;
  for (const line of addedLines(file)) {
    const name = parseTestHeader(line.content);
    if (name !== null) {
      if (current) blocks.push(current);
      current = { name, line: line.newLineNumber ?? 0, lines: [line] };
    } else if (current) {
      current.lines.push(line);
    }
  }
  if (current) blocks.push(current);
  return blocks;
}

const SKIP_MARKERS: ReadonlyArray<{ pattern: RegExp; label: string }> = [
  { pattern: /\.skip\s*\(/, label: "skipped test (.skip)" },
  { pattern: /\.only\s*\(/, label: "focused test (.only)" },
  { pattern: /\bxit\s*\(/, label: "skipped test (xit)" },
  { pattern: /\bxdescribe\s*\(/, label: "skipped suite (xdescribe)" },
  { pattern: /\bfit\s*\(/, label: "focused test (fit)" },
  { pattern: /\bfdescribe\s*\(/, label: "focused suite (fdescribe)" },
  { pattern: /@Ignore\b/, label: "ignored test (@Ignore)" },
  { pattern: /@Disabled\b/, label: "disabled test (@Disabled)" },
  { pattern: /pytest\.mark\.skip/, label: "skipped test (pytest.mark.skip)" },
  { pattern: /pytest\.mark\.xfail/, label: "expected-failure test (pytest.mark.xfail)" },
  { pattern: /\bt\.Skip\s*\(/, label: "skipped test (t.Skip)" },
];

const SLEEP_PATTERNS: readonly RegExp[] = [
  /setTimeout\s*\(/,
  /\bsleep\s*\(/,
  /time\.sleep\s*\(/,
  /Thread\.sleep\s*\(/,
  /\bcy\.wait\s*\(/,
  /browser\.sleep\s*\(/,
  /await\s+new\s+Promise\s*\(/,
  /page\.waitForTimeout\s*\(/,
];

const TODO_PATTERNS: readonly RegExp[] = [
  /\.todo\s*\(/,
  /it\.todo\b/,
  /test\.todo\b/,
  /pytest\.mark\.todo/,
  /\bxit\s*\(/,
];

const EMPTY_CATCH = /catch\s*(?:\([^)]*\))?\s*\{\s*\}/;

const TAUTOLOGY = /expect\s*\(\s*(true|false|-?\d+)\s*\)\s*\.(?:toBe|toEqual|toStrictEqual)\s*\(\s*(true|false|-?\d+)\s*\)/;
const TAUTOLOGY_ASSERT = /\bassert(?:True|False)?\s*\(\s*(true|false)\s*\)/i;

function isBodylessHeader(content: string): boolean {
  return BODYLESS_HEADER.test(content);
}

/** Rule: skipped or focused tests and suites. */
export const skippedTestRule: Rule = {
  id: "test-skip",
  defaultSeverity: "major",
  description: "Detects skipped (.skip, xit, @Ignore) or focused (.only, fit) tests.",
  check(diff: FileDiff): ReturnType<Rule["check"]> {
    if (!diff.isTestFile) return [];
    const out: ReturnType<Rule["check"]> = [];
    for (const line of addedLines(diff)) {
      for (const marker of SKIP_MARKERS) {
        if (marker.pattern.test(line.content)) {
          out.push(
            finding(this, {
              message: `Disabled or focused test detected: ${marker.label}.`,
              file: diff.path,
              line: line.newLineNumber ?? 0,
              evidence: line.content.trim(),
              suggestion: "Re-enable the test or remove the .only/.skip before merging.",
            }),
          );
          break;
        }
      }
    }
    return out;
  },
};

/** Rule: tests that contain no assertions. */
export const noAssertionRule: Rule = {
  id: "test-no-assertion",
  defaultSeverity: "major",
  description: "Detects test cases that contain no assertions.",
  check(diff: FileDiff): ReturnType<Rule["check"]> {
    if (!diff.isTestFile) return [];
    const out: ReturnType<Rule["check"]> = [];
    for (const block of scanTestBlocks(diff)) {
      if (isBodylessHeader(block.lines[0]?.content ?? "")) continue;
      if (block.name.length === 0 && block.lines.length <= 1) continue;
      if (hasAssertion(block.lines)) continue;
      out.push(
        finding(this, {
          message: `Test "${block.name || "(anonymous)"}" has no assertions.`,
          file: diff.path,
          line: block.line,
          evidence: block.lines[0]?.content.trim(),
          suggestion: "Add an assertion that fails when the behavior regresses.",
        }),
      );
    }
    return out;
  },
};

/** Rule: sleep/timeout based waits inside tests. */
export const sleepWaitRule: Rule = {
  id: "test-sleep",
  defaultSeverity: "major",
  description: "Detects sleep/setTimeout-based waits, which cause flaky tests.",
  check(diff: FileDiff): ReturnType<Rule["check"]> {
    if (!diff.isTestFile) return [];
    const out: ReturnType<Rule["check"]> = [];
    for (const line of addedLines(diff)) {
      if (contains([line], SLEEP_PATTERNS)) {
        out.push(
          finding(this, {
            message: "Test uses a sleep/timeout-based wait, which is flaky and slow.",
            file: diff.path,
            line: line.newLineNumber ?? 0,
            evidence: line.content.trim(),
            suggestion: "Wait for a deterministic condition or use fake timers.",
          }),
        );
      }
    }
    return out;
  },
};

/** Rule: tautological assertions such as `expect(true).toBe(true)`. */
export const tautologyRule: Rule = {
  id: "test-tautology",
  defaultSeverity: "major",
  description: "Detects assertions that are always true and validate nothing.",
  check(diff: FileDiff): ReturnType<Rule["check"]> {
    const out: ReturnType<Rule["check"]> = [];
    for (const line of addedLines(diff)) {
      const match = TAUTOLOGY.exec(line.content);
      if (match && match[1] === match[2]) {
        out.push(
          finding(this, {
            message: `Tautological assertion \`${match[0].trim()}\` always passes.`,
            file: diff.path,
            line: line.newLineNumber ?? 0,
            evidence: line.content.trim(),
            suggestion: "Assert on the actual output of the code under test.",
          }),
        );
        continue;
      }
      if (TAUTOLOGY_ASSERT.test(line.content)) {
        out.push(
          finding(this, {
            message: "Tautological assertion on a boolean literal.",
            file: diff.path,
            line: line.newLineNumber ?? 0,
            evidence: line.content.trim(),
            suggestion: "Assert on a value produced by the code under test.",
          }),
        );
      }
    }
    return out;
  },
};

/** Rule: `.todo` placeholders left in the suite. */
export const todoTestRule: Rule = {
  id: "test-todo",
  defaultSeverity: "minor",
  description: "Detects `.todo` tests that were never implemented.",
  check(diff: FileDiff): ReturnType<Rule["check"]> {
    if (!diff.isTestFile) return [];
    const out: ReturnType<Rule["check"]> = [];
    for (const line of addedLines(diff)) {
      if (contains([line], TODO_PATTERNS)) {
        out.push(
          finding(this, {
            message: "Unimplemented `.todo` test added.",
            file: diff.path,
            line: line.newLineNumber ?? 0,
            evidence: line.content.trim(),
            suggestion: "Implement the test or track it in an issue instead.",
          }),
        );
      }
    }
    return out;
  },
};

/** Rule: tests whose only assertion is a snapshot match. */
export const snapshotOnlyRule: Rule = {
  id: "test-snapshot-only",
  defaultSeverity: "minor",
  description: "Detects tests that assert only on snapshots.",
  check(diff: FileDiff): ReturnType<Rule["check"]> {
    if (!diff.isTestFile) return [];
    const out: ReturnType<Rule["check"]> = [];
    for (const block of scanTestBlocks(diff)) {
      if (isBodylessHeader(block.lines[0]?.content ?? "")) continue;
      if (!hasSnapshot(block.lines)) continue;
      const assertLines = block.lines.filter((line) =>
        ASSERTION_PATTERNS.some((pattern) => pattern.test(line.content)),
      );
      const onlySnapshots =
        assertLines.length > 0 &&
        assertLines.every((line) => SNAPSHOT_PATTERNS.some((p) => p.test(line.content)));
      if (onlySnapshots) {
        out.push(
          finding(this, {
            message: `Test "${block.name || "(anonymous)"}" asserts only on snapshots.`,
            file: diff.path,
            line: block.line,
            evidence: block.lines[0]?.content.trim(),
            suggestion: "Add explicit assertions on observable behavior.",
          }),
        );
      }
    }
    return out;
  },
};

/** Rule: empty `catch` blocks that swallow errors. */
export const emptyCatchRule: Rule = {
  id: "test-empty-catch",
  defaultSeverity: "minor",
  description: "Detects empty catch blocks that silently swallow failures.",
  check(diff: FileDiff): ReturnType<Rule["check"]> {
    const out: ReturnType<Rule["check"]> = [];
    for (const line of addedLines(diff)) {
      if (EMPTY_CATCH.test(line.content)) {
        out.push(
          finding(this, {
            message: "Empty catch block silently swallows errors.",
            file: diff.path,
            line: line.newLineNumber ?? 0,
            evidence: line.content.trim(),
            suggestion: "Handle the error, rethrow it, or assert it was thrown.",
          }),
        );
      }
    }
    return out;
  },
};

/** All test-smell rules, in reporting order. */
export const testSmellRules: readonly Rule[] = [
  skippedTestRule,
  noAssertionRule,
  sleepWaitRule,
  tautologyRule,
  todoTestRule,
  snapshotOnlyRule,
  emptyCatchRule,
];
