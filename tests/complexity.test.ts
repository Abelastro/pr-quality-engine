import { describe, expect, it } from "vitest";
import {
  deepNestingRule,
  highBranchRule,
  longFunctionRule,
} from "../src/rules/complexity.js";
import { addedFileDiff, runRule } from "./support.js";

function manyLines(count: number, text = "  doWork();"): string[] {
  return Array.from({ length: count }, () => text);
}

describe("longFunctionRule", () => {
  it("flags a large contiguous added block", () => {
    const diff = addedFileDiff("src/big.ts", [
      "function big() {",
      ...manyLines(45),
      "}",
    ]);
    const findings = runRule(longFunctionRule, diff);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.meta?.["length"]).toBeGreaterThanOrEqual(40);
  });

  it("does not flag a small change", () => {
    const diff = addedFileDiff("src/small.ts", ["function small() {", "  return 1;", "}"]);
    expect(runRule(longFunctionRule, diff)).toHaveLength(0);
  });

  it("respects a custom threshold", () => {
    const diff = addedFileDiff("src/med.ts", manyLines(10));
    expect(runRule(longFunctionRule, diff, { options: { maxFunctionLines: 5 } })).toHaveLength(1);
  });

  it("ignores test files", () => {
    const diff = addedFileDiff("tests/big.test.ts", manyLines(45, "  expect(1).toBe(1);"));
    expect(runRule(longFunctionRule, diff)).toHaveLength(0);
  });
});

describe("deepNestingRule", () => {
  it("flags deeply nested code", () => {
    const diff = addedFileDiff("src/nested.ts", [
      "if (a) {",
      "  if (b) {",
      "    if (c) {",
      "      if (d) {",
      "        if (e) {",
      "          run();",
      "        }",
      "      }",
      "    }",
      "  }",
      "}",
    ]);
    const findings = runRule(deepNestingRule, diff);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.meta?.["depth"]).toBeGreaterThanOrEqual(5);
  });

  it("does not flag shallow code", () => {
    const diff = addedFileDiff("src/flat.ts", ["if (a) {", "  run();", "}"]);
    expect(runRule(deepNestingRule, diff)).toHaveLength(0);
  });
});

describe("highBranchRule", () => {
  it("flags many branch points", () => {
    const lines = Array.from({ length: 16 }, (_, i) => `if (x${i} && y${i}) { return ${i}; }`);
    const diff = addedFileDiff("src/branchy.ts", lines);
    const findings = runRule(highBranchRule, diff);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.meta?.["branches"]).toBeGreaterThanOrEqual(15);
  });

  it("does not flag a few branches", () => {
    const diff = addedFileDiff("src/ok.ts", ["if (a) { return 1; }"]);
    expect(runRule(highBranchRule, diff)).toHaveLength(0);
  });
});
