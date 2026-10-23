import { describe, expect, it } from "vitest";
import {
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
  todoTestRule,
} from "../src/rules/testSmells.js";
import type { DiffLine } from "../src/types.js";
import { addedFileDiff, parse, runRule } from "./support.js";

function line(content: string, n = 1): DiffLine {
  return { type: "add", content, oldLineNumber: null, newLineNumber: n };
}

describe("parseTestHeader", () => {
  it("extracts a name from it(...)", () => {
    expect(parseTestHeader("it('adds numbers', () => {")).toBe("adds numbers");
  });

  it("extracts a name from test.skip(...)", () => {
    expect(parseTestHeader("test.skip(`does x`, () => {")).toBe("does x");
  });

  it("detects python test functions", () => {
    expect(parseTestHeader("def test_parse():")).toBe("test_parse");
  });

  it("detects go test functions", () => {
    expect(parseTestHeader("func TestParse(t *testing.T) {")).toBe("TestParse");
  });

  it("returns null for non-test lines", () => {
    expect(parseTestHeader("const x = 1;")).toBeNull();
  });

  it("reports an empty name for nameless it()", () => {
    expect(parseTestHeader("it(123)")).toBe("");
  });
});

describe("isTestDeclaration", () => {
  it("is true for a test and false for a describe", () => {
    expect(isTestDeclaration("it('x', () => {})")).toBe(true);
    expect(isTestDeclaration("describe('group', () => {})")).toBe(false);
  });
});

describe("scanTestBlocks", () => {
  it("groups added lines between test declarations", () => {
    const diff = addedFileDiff("tests/a.test.ts", [
      "it('one', () => {",
      "  expect(1).toBe(1);",
      "});",
      "it('two', () => {",
      "  expect(2).toBe(2);",
      "});",
    ]);
    const blocks = scanTestBlocks(parse(diff)[0]!);
    expect(blocks).toHaveLength(2);
    expect(blocks[0]?.name).toBe("one");
    expect(blocks[1]?.name).toBe("two");
  });
});

describe("assertion helpers", () => {
  it("detects assertions", () => {
    expect(hasAssertion([line("expect(a).toBe(b);")])).toBe(true);
    expect(hasAssertion([line("assert.Equal(t, a, b)")])).toBe(true);
    expect(hasAssertion([line("doThing();")])).toBe(false);
  });

  it("detects snapshot matchers", () => {
    expect(hasSnapshot([line("expect(x).toMatchSnapshot();")])).toBe(true);
    expect(hasSnapshot([line("expect(x).toBe(1);")])).toBe(false);
  });
});

describe("skippedTestRule", () => {
  it("flags .skip", () => {
    const diff = addedFileDiff("tests/a.test.ts", ["it.skip('x', () => {});"]);
    expect(runRule(skippedTestRule, diff)).toHaveLength(1);
  });

  it("flags .only", () => {
    const diff = addedFileDiff("tests/a.test.ts", ["describe.only('g', () => {});"]);
    expect(runRule(skippedTestRule, diff)).toHaveLength(1);
  });

  it("flags xit and @Ignore", () => {
    const diff = addedFileDiff("tests/a.test.ts", ["xit('x', () => {});", "@Ignore"]);
    expect(runRule(skippedTestRule, diff)).toHaveLength(2);
  });

  it("flags pytest.mark.skip", () => {
    const diff = addedFileDiff("tests/test_a.py", ["@pytest.mark.skip", "def test_x():"]);
    expect(runRule(skippedTestRule, diff)).toHaveLength(1);
  });

  it("ignores a normal test", () => {
    const diff = addedFileDiff("tests/a.test.ts", ["it('x', () => { expect(1).toBe(1); });"]);
    expect(runRule(skippedTestRule, diff)).toHaveLength(0);
  });

  it("ignores non-test files", () => {
    const diff = addedFileDiff("src/a.ts", ["it.skip('x', () => {});"]);
    expect(runRule(skippedTestRule, diff)).toHaveLength(0);
  });
});

describe("noAssertionRule", () => {
  it("flags a test without assertions", () => {
    const diff = addedFileDiff("tests/a.test.ts", [
      "it('does a thing', () => {",
      "  doSomething();",
      "});",
    ]);
    const findings = runRule(noAssertionRule, diff);
    expect(findings).toHaveLength(1);
    expect(findings[0]?.message).toContain("does a thing");
  });

  it("passes a test with an assertion", () => {
    const diff = addedFileDiff("tests/a.test.ts", [
      "it('does a thing', () => {",
      "  expect(doSomething()).toBe(true);",
      "});",
    ]);
    expect(runRule(noAssertionRule, diff)).toHaveLength(0);
  });

  it("does not flag a skipped (bodyless) test", () => {
    const diff = addedFileDiff("tests/a.test.ts", ["it.skip('x', () => {});"]);
    expect(runRule(noAssertionRule, diff)).toHaveLength(0);
  });
});

describe("sleepWaitRule", () => {
  it.each([
    ["setTimeout(fn, 100);"],
    ["time.sleep(1)"],
    ["Thread.sleep(500);"],
    ["await new Promise((r) => setTimeout(r, 10));"],
    ["cy.wait(1000);"],
  ])("flags wait pattern %s", (snippet) => {
    const diff = addedFileDiff("tests/a.test.ts", [snippet]);
    expect(runRule(sleepWaitRule, diff).length).toBeGreaterThan(0);
  });

  it("ignores a deterministic wait", () => {
    const diff = addedFileDiff("tests/a.test.ts", ["await waitFor(() => expect(x).toBe(1));"]);
    expect(runRule(sleepWaitRule, diff)).toHaveLength(0);
  });
});

describe("tautologyRule", () => {
  it("flags expect(true).toBe(true)", () => {
    const diff = addedFileDiff("tests/a.test.ts", ["expect(true).toBe(true);"]);
    expect(runRule(tautologyRule, diff)).toHaveLength(1);
  });

  it("flags expect(1).toEqual(1)", () => {
    const diff = addedFileDiff("tests/a.test.ts", ["expect(1).toEqual(1);"]);
    expect(runRule(tautologyRule, diff)).toHaveLength(1);
  });

  it("does not flag differing literals", () => {
    const diff = addedFileDiff("tests/a.test.ts", ["expect(1).toBe(2);"]);
    expect(runRule(tautologyRule, diff)).toHaveLength(0);
  });

  it("does not flag real assertions", () => {
    const diff = addedFileDiff("tests/a.test.ts", ["expect(add(1, 2)).toBe(3);"]);
    expect(runRule(tautologyRule, diff)).toHaveLength(0);
  });
});

describe("todoTestRule", () => {
  it("flags it.todo", () => {
    const diff = addedFileDiff("tests/a.test.ts", ["it.todo('implement later');"]);
    expect(runRule(todoTestRule, diff)).toHaveLength(1);
  });

  it("ignores implemented tests", () => {
    const diff = addedFileDiff("tests/a.test.ts", ["it('x', () => { expect(1).toBe(1); });"]);
    expect(runRule(todoTestRule, diff)).toHaveLength(0);
  });
});

describe("snapshotOnlyRule", () => {
  it("flags a snapshot-only test", () => {
    const diff = addedFileDiff("tests/a.test.ts", [
      "it('renders', () => {",
      "  expect(container).toMatchSnapshot();",
      "});",
    ]);
    expect(runRule(snapshotOnlyRule, diff)).toHaveLength(1);
  });

  it("does not flag a test with a real assertion too", () => {
    const diff = addedFileDiff("tests/a.test.ts", [
      "it('renders', () => {",
      "  expect(container).toMatchSnapshot();",
      "  expect(count).toBe(2);",
      "});",
    ]);
    expect(runRule(snapshotOnlyRule, diff)).toHaveLength(0);
  });
});

describe("emptyCatchRule", () => {
  it("flags an empty catch block", () => {
    const diff = addedFileDiff("src/a.ts", ["try { run(); } catch (e) {}"]);
    expect(runRule(emptyCatchRule, diff)).toHaveLength(1);
  });

  it("does not flag an opening catch brace without a body", () => {
    const diff = addedFileDiff("src/a.ts", ["} catch {"]);
    expect(runRule(emptyCatchRule, diff)).toHaveLength(0);
  });

  it("ignores a catch with a body", () => {
    const diff = addedFileDiff("src/a.ts", ["} catch (e) { report(e); }"]);
    expect(runRule(emptyCatchRule, diff)).toHaveLength(0);
  });
});
