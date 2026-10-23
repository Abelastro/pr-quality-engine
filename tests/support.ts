import { parseDiff } from "../src/analyzer/diff.js";
import type { Rule, RuleContext } from "../src/rules/base.js";
import type { EngineConfig, FileDiff, Finding } from "../src/types.js";

/** Parse a diff into file diffs for assertions. */
export function parse(diff: string): FileDiff[] {
  return parseDiff(diff);
}

/** Run a single rule across every file in a diff string. */
export function runRule(
  rule: Rule,
  diff: string,
  opts: { options?: Record<string, unknown>; config?: EngineConfig } = {},
): Finding[] {
  const files = parseDiff(diff);
  const ctx: RuleContext = {
    files,
    options: opts.options ?? {},
    config: opts.config ?? {},
  };
  const out: Finding[] = [];
  for (const file of files) out.push(...rule.check(file, ctx));
  return out;
}

/** Build a minimal single-file diff around the provided added lines. */
export function addedFileDiff(path: string, added: string[]): string {
  const body = added.map((line) => `+${line}`).join("\n");
  return [
    `diff --git a/${path} b/${path}`,
    "--- /dev/null",
    `+++ b/${path}`,
    `@@ -0,0 +1,${added.length} @@`,
    body,
    "",
  ].join("\n");
}

/** Build an in-memory CLI IO stub for tests. */
export function makeIO(files: Record<string, string> = {}, stdin = ""): {
  io: import("../src/cli.js").CliIO;
  stdout: string[];
  stderr: string[];
} {
  const stdout: string[] = [];
  const stderr: string[] = [];
  return {
    io: {
      readFile: (path: string): string => {
        const value = files[path];
        if (value === undefined) throw new Error(`no such file: ${path}`);
        return value;
      },
      readStdin: (): string => stdin,
      stdout: (text: string): void => {
        stdout.push(text);
      },
      stderr: (text: string): void => {
        stderr.push(text);
      },
    },
    stdout,
    stderr,
  };
}
