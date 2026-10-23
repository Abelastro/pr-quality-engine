import type { DiffLine, FileDiff, Hunk } from "../types.js";

/**
 * Heuristically decide whether a path refers to a test file.
 *
 * Recognizes common JavaScript/TypeScript, Python, Go, Java, Kotlin, C#, and
 * Ruby conventions as well as conventional `test`/`__tests__` directories.
 */
export function isTestPath(path: string): boolean {
  const normalized = path.replace(/\\/g, "/").toLowerCase();
  const segments = normalized.split("/");
  const base = segments[segments.length - 1] ?? "";

  const dirs = new Set(["test", "tests", "__tests__", "spec", "specs", "testing", "e2e", "it"]);
  for (let i = 0; i < segments.length - 1; i += 1) {
    const segment = segments[i];
    if (segment !== undefined && dirs.has(segment)) return true;
  }

  if (/\.(test|spec)\.(?:[cm]?[jt]sx?)$/.test(base)) return true;
  if (/_test\.(?:go|py|rb|js|ts|tsx|jsx)$/.test(base)) return true;
  if (/^test_.*\.py$/.test(base)) return true;
  if (/tests?\.(?:java|kt|kts|cs|scala)$/.test(base)) return true;
  if (/_spec\.(?:rb)$/.test(base)) return true;
  return false;
}

/** Strip a leading `a/` or `b/` prefix and normalize `/dev/null` to `null`. */
function parsePath(raw: string): string | null {
  let value = raw.trim();
  if (value === "/dev/null") return null;
  if (value.startsWith('"') && value.endsWith('"') && value.length >= 2) {
    value = value.slice(1, -1);
  }
  if (value.startsWith("a/") || value.startsWith("b/")) {
    value = value.slice(2);
  }
  return value.length > 0 ? value : null;
}

/** Parse a hunk header such as `@@ -1,4 +1,6 @@ heading`. */
function parseHunkHeader(line: string): Hunk | null {
  const match = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(line);
  if (!match) return null;
  return {
    oldStart: Number(match[1]),
    oldLines: match[2] === undefined ? 1 : Number(match[2]),
    newStart: Number(match[3]),
    newLines: match[4] === undefined ? 1 : Number(match[4]),
    heading: match[5] ?? "",
    lines: [],
  };
}

function createFile(oldPath: string, newPath: string): FileDiff {
  const path = newPath || oldPath;
  return {
    path,
    oldPath: oldPath || path,
    isNew: false,
    isDeleted: false,
    isRenamed: false,
    isBinary: false,
    isTestFile: false,
    hunks: [],
    additions: 0,
    deletions: 0,
  };
}

/**
 * Parse a unified diff (as produced by `git diff`/`git format-patch`) into a
 * list of {@link FileDiff} values.
 *
 * Handles new/deleted files, renames, binary markers, multi-hunk files, and
 * the `\ No newline at end of file` marker. Malformed input yields an empty or
 * partial result rather than throwing.
 */
export function parseDiff(input: string): FileDiff[] {
  const files: FileDiff[] = [];
  if (typeof input !== "string" || input.length === 0) return files;

  const lines = input.split(/\r?\n/);
  let current: FileDiff | null = null;
  let hunk: Hunk | null = null;
  let oldNo = 0;
  let newNo = 0;

  const finalizeHunk = (): void => {
    if (current && hunk) {
      current.hunks.push(hunk);
      hunk = null;
    }
  };

  const finalizeFile = (): void => {
    if (current) {
      finalizeHunk();
      current.isTestFile = isTestPath(current.path);
      files.push(current);
      current = null;
    }
  };

  for (const line of lines) {
    if (line.startsWith("diff --git ")) {
      finalizeFile();
      const match = /^diff --git a\/(.*) b\/(.*)$/.exec(line);
      current = createFile(match?.[1] ?? "", match?.[2] ?? "");
      continue;
    }

    if (!current) {
      if (line.startsWith("--- ")) {
        current = createFile("", "");
      } else {
        continue;
      }
    }

    if (line.startsWith("@@")) {
      finalizeHunk();
      const parsed = parseHunkHeader(line);
      if (parsed) {
        hunk = parsed;
        oldNo = parsed.oldStart;
        newNo = parsed.newStart;
      }
      continue;
    }

    if (hunk) {
      if (line.startsWith("+")) {
        hunk.lines.push({
          type: "add",
          content: line.slice(1),
          oldLineNumber: null,
          newLineNumber: newNo,
        });
        newNo += 1;
        current.additions += 1;
        continue;
      }
      if (line.startsWith("-")) {
        hunk.lines.push({
          type: "del",
          content: line.slice(1),
          oldLineNumber: oldNo,
          newLineNumber: null,
        });
        oldNo += 1;
        current.deletions += 1;
        continue;
      }
      if (line.startsWith("\\")) {
        continue;
      }
      if (line.startsWith(" ")) {
        hunk.lines.push({
          type: "context",
          content: line.slice(1),
          oldLineNumber: oldNo,
          newLineNumber: newNo,
        });
        oldNo += 1;
        newNo += 1;
        continue;
      }
      continue;
    }

    if (line.startsWith("new file mode")) {
      current.isNew = true;
      continue;
    }
    if (line.startsWith("deleted file mode")) {
      current.isDeleted = true;
      continue;
    }
    if (line.startsWith("rename from ")) {
      current.oldPath = line.slice("rename from ".length).trim();
      current.isRenamed = true;
      continue;
    }
    if (line.startsWith("rename to ")) {
      current.path = line.slice("rename to ".length).trim();
      current.isRenamed = true;
      continue;
    }
    if (line.startsWith("Binary files") || line.startsWith("GIT binary patch")) {
      current.isBinary = true;
      continue;
    }
    if (line.startsWith("--- ")) {
      const parsed = parsePath(line.slice(4));
      if (parsed === null) {
        current.isNew = true;
      } else {
        current.oldPath = parsed;
      }
      continue;
    }
    if (line.startsWith("+++ ")) {
      const parsed = parsePath(line.slice(4));
      if (parsed === null) {
        current.isDeleted = true;
      } else {
        current.path = parsed;
      }
      continue;
    }
  }

  finalizeFile();
  return files;
}

/** Collect every added line across all hunks of a file, in order. */
export function addedLines(file: FileDiff): DiffLine[] {
  const out: DiffLine[] = [];
  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      if (line.type === "add") out.push(line);
    }
  }
  return out;
}

/** Collect every removed line across all hunks of a file, in order. */
export function removedLines(file: FileDiff): DiffLine[] {
  const out: DiffLine[] = [];
  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      if (line.type === "del") out.push(line);
    }
  }
  return out;
}

/** Collect every line (added, removed, context) across all hunks of a file. */
export function allLines(file: FileDiff): DiffLine[] {
  const out: DiffLine[] = [];
  for (const hunk of file.hunks) {
    for (const line of hunk.lines) out.push(line);
  }
  return out;
}
