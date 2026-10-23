import { describe, expect, it } from "vitest";
import {
  addedLines,
  allLines,
  isTestPath,
  parseDiff,
  removedLines,
} from "../src/analyzer/diff.js";

const MULTI_HUNK = [
  "diff --git a/src/foo.ts b/src/foo.ts",
  "index 1111111..2222222 100644",
  "--- a/src/foo.ts",
  "+++ b/src/foo.ts",
  "@@ -1,3 +1,4 @@",
  " import x from 'x';",
  "-const a = 1;",
  "+const a = 2;",
  "+const b = 3;",
  " export default a;",
  "@@ -10,2 +11,2 @@ helper",
  "-old();",
  "+new();",
  " context();",
  "",
].join("\n");

describe("parseDiff", () => {
  it("returns an empty array for empty input", () => {
    expect(parseDiff("")).toEqual([]);
  });

  it("ignores input that is not a diff", () => {
    expect(parseDiff("hello world\nnot a diff")).toEqual([]);
  });

  it("parses a multi-hunk file with two hunks", () => {
    const files = parseDiff(MULTI_HUNK);
    expect(files).toHaveLength(1);
    expect(files[0]?.hunks).toHaveLength(2);
  });

  it("tracks additions and deletions", () => {
    const file = parseDiff(MULTI_HUNK)[0];
    expect(file?.additions).toBe(3);
    expect(file?.deletions).toBe(2);
  });

  it("assigns correct new line numbers within the first hunk", () => {
    const file = parseDiff(MULTI_HUNK)[0];
    const hunk = file?.hunks[0];
    expect(hunk?.newStart).toBe(1);
    const added = hunk?.lines.filter((line) => line.type === "add");
    expect(added?.map((line) => line.newLineNumber)).toEqual([2, 3]);
  });

  it("assigns correct old line numbers to removed lines", () => {
    const file = parseDiff(MULTI_HUNK)[0];
    const removed = removedLines(file!);
    expect(removed.map((line) => line.oldLineNumber)).toEqual([2, 10]);
    expect(removed.map((line) => line.newLineNumber)).toEqual([null, null]);
  });

  it("reads the hunk heading", () => {
    const file = parseDiff(MULTI_HUNK)[0];
    expect(file?.hunks[1]?.heading).toBe("helper");
  });

  it("collects added, removed and all lines across hunks", () => {
    const file = parseDiff(MULTI_HUNK)[0]!;
    expect(addedLines(file).map((l) => l.content)).toEqual([
      "const a = 2;",
      "const b = 3;",
      "new();",
    ]);
    expect(removedLines(file)).toHaveLength(2);
    expect(allLines(file)).toHaveLength(8);
  });

  it("detects a new file", () => {
    const diff = [
      "diff --git a/src/new.ts b/src/new.ts",
      "new file mode 100644",
      "index 0000000..1111111",
      "--- /dev/null",
      "+++ b/src/new.ts",
      "@@ -0,0 +1,2 @@",
      "+line one",
      "+line two",
      "",
    ].join("\n");
    const file = parseDiff(diff)[0];
    expect(file?.isNew).toBe(true);
    expect(file?.isDeleted).toBe(false);
    expect(file?.path).toBe("src/new.ts");
    expect(file?.additions).toBe(2);
  });

  it("detects a deleted file", () => {
    const diff = [
      "diff --git a/src/old.ts b/src/old.ts",
      "deleted file mode 100644",
      "--- a/src/old.ts",
      "+++ /dev/null",
      "@@ -1,2 +0,0 @@",
      "-gone one",
      "-gone two",
      "",
    ].join("\n");
    const file = parseDiff(diff)[0];
    expect(file?.isDeleted).toBe(true);
    expect(file?.deletions).toBe(2);
  });

  it("detects and records a rename", () => {
    const diff = [
      "diff --git a/src/old.ts b/src/new.ts",
      "similarity index 90%",
      "rename from src/old.ts",
      "rename to src/new.ts",
      "index 111..222 100644",
      "--- a/src/old.ts",
      "+++ b/src/new.ts",
      "@@ -1 +1 @@",
      "-before",
      "+after",
      "",
    ].join("\n");
    const file = parseDiff(diff)[0];
    expect(file?.isRenamed).toBe(true);
    expect(file?.oldPath).toBe("src/old.ts");
    expect(file?.path).toBe("src/new.ts");
  });

  it("handles multiple files in one diff", () => {
    const diff = [
      "diff --git a/a.ts b/a.ts",
      "--- a/a.ts",
      "+++ b/a.ts",
      "@@ -1 +1 @@",
      "-a",
      "+aa",
      "diff --git a/b.ts b/b.ts",
      "--- a/b.ts",
      "+++ b/b.ts",
      "@@ -1 +1 @@",
      "-b",
      "+bb",
      "",
    ].join("\n");
    expect(parseDiff(diff).map((f) => f.path)).toEqual(["a.ts", "b.ts"]);
  });

  it("marks binary files", () => {
    const diff = [
      "diff --git a/logo.png b/logo.png",
      "index 111..222 100644",
      "Binary files a/logo.png and b/logo.png differ",
      "",
    ].join("\n");
    expect(parseDiff(diff)[0]?.isBinary).toBe(true);
  });

  it("ignores the no-newline marker", () => {
    const diff = [
      "diff --git a/a.ts b/a.ts",
      "--- a/a.ts",
      "+++ b/a.ts",
      "@@ -1 +1 @@",
      "-a",
      "+aa",
      "\\ No newline at end of file",
      "",
    ].join("\n");
    const file = parseDiff(diff)[0]!;
    expect(allLines(file)).toHaveLength(2);
  });

  it("uses the new path for test detection after a rename into tests/", () => {
    const diff = [
      "diff --git a/foo.ts b/tests/foo.test.ts",
      "rename from foo.ts",
      "rename to tests/foo.test.ts",
      "",
    ].join("\n");
    expect(parseDiff(diff)[0]?.isTestFile).toBe(true);
  });
});

describe("isTestPath", () => {
  it.each([
    ["src/foo.test.ts", true],
    ["src/foo.spec.tsx", true],
    ["tests/foo.ts", true],
    ["__tests__/foo.js", true],
    ["pkg/handler_test.go", true],
    ["app/test_handler.py", true],
    ["handler_test.py", true],
    ["src/main/java/FooTest.java", true],
    ["spec/models/user_spec.rb", true],
    ["src/latest.ts", false],
    ["src/contest.ts", false],
    ["src/index.ts", false],
    ["scripts/build.mjs", false],
  ])("classifies %s as test=%s", (path, expected) => {
    expect(isTestPath(path)).toBe(expected);
  });
});
