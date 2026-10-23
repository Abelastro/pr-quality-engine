import { describe, expect, it } from "vitest";
import { coverageDeltaRule } from "../src/rules/coverageDelta.js";
import { addedFileDiff, runRule } from "./support.js";

function twoFiles(source: string[], test: string[]): string {
  return `${addedFileDiff("src/feature.ts", source)}\n${addedFileDiff("tests/feature.test.ts", test)}`;
}

describe("coverageDeltaRule", () => {
  it("flags a source change with no test changes", () => {
    const diff = addedFileDiff("src/feature.ts", [
      "export function add(a: number, b: number): number {",
      "  return a + b;",
      "}",
    ]);
    const findings = runRule(coverageDeltaRule, diff);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.meta?.["testLines"]).toBe(0);
  });

  it("does not flag when tests were added", () => {
    const diff = twoFiles(
      ["export function add(a: number, b: number): number {", "  return a + b;", "}"],
      ["it('adds', () => {", "  expect(add(1, 2)).toBe(3);", "});"],
    );
    expect(runRule(coverageDeltaRule, diff)).toHaveLength(0);
  });

  it("ignores test-only diffs", () => {
    const diff = addedFileDiff("tests/feature.test.ts", ["it('x', () => {});"]);
    expect(runRule(coverageDeltaRule, diff)).toHaveLength(0);
  });

  it("ignores comment-only and blank changes", () => {
    const diff = addedFileDiff("src/feature.ts", ["// just a note", "", "/* block */"]);
    expect(runRule(coverageDeltaRule, diff)).toHaveLength(0);
  });

  it("ignores deleted source files", () => {
    const diff = [
      "diff --git a/src/gone.ts b/src/gone.ts",
      "deleted file mode 100644",
      "--- a/src/gone.ts",
      "+++ /dev/null",
      "@@ -1,1 +0,0 @@",
      "-export const x = 1;",
      "",
    ].join("\n");
    expect(runRule(coverageDeltaRule, diff)).toHaveLength(0);
  });

  it("enforces a minimum ratio when configured", () => {
    const diff = twoFiles(
      ["a();", "b();", "c();", "d();"],
      ["it('x', () => {});"],
    );
    const findings = runRule(coverageDeltaRule, diff, { options: { minimumRatio: 1 } });
    expect(findings).toHaveLength(1);
  });
});
