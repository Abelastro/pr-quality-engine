#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { Analyzer } from "./analyzer/engine.js";
import { renderMarkdown } from "./report/renderer.js";
import { renderSarifString } from "./report/sarif.js";
import {
  meetsSeverity,
  SEVERITY_ORDER,
  type AnalysisReport,
  type EngineConfig,
  type Severity,
} from "./types.js";

/** Injectable IO used by the CLI, enabling fully offline unit testing. */
export interface CliIO {
  readFile(path: string): string;
  readStdin(): string;
  stdout(text: string): void;
  stderr(text: string): void;
}

/** Supported output formats. */
export type OutputFormat = "markdown" | "sarif" | "json";

/** Parse result for a single CLI invocation. */
export interface ParsedArgs {
  diffPath: string;
  format: OutputFormat;
  configPath?: string;
  failSeverity?: Severity;
  help: boolean;
}

const USAGE = [
  "pr-quality-engine",
  "",
  "Usage:",
  "  prqe analyze <diff-file> [options]",
  "",
  "Arguments:",
  "  <diff-file>              Path to a unified diff, or '-' to read stdin.",
  "",
  "Options:",
  "  -f, --format <format>    Output format: markdown | sarif | json (default: markdown).",
  "  -c, --config <file>      Path to a JSON engine config.",
  "      --fail-severity <s>  Fail (exit 1) at or above: info|minor|major|critical.",
  "  -h, --help               Show this help.",
].join("\n");

function defaultIO(): CliIO {
  return {
    readFile: (path) => readFileSync(path, "utf8"),
    readStdin: () => readFileSync(0, "utf8"),
    stdout: (text) => process.stdout.write(text.endsWith("\n") ? text : `${text}\n`),
    stderr: (text) => process.stderr.write(text.endsWith("\n") ? text : `${text}\n`),
  };
}

function isSeverity(value: string): value is Severity {
  return (SEVERITY_ORDER as readonly string[]).includes(value);
}

/** Parse CLI arguments without external dependencies. */
export function parseArgs(argv: readonly string[]): ParsedArgs {
  const args = [...argv];
  const command = args.shift();
  if (command !== "analyze") {
    return { diffPath: "", format: "markdown", help: true };
  }
  const result: ParsedArgs = { diffPath: "", format: "markdown", help: false };
  while (args.length > 0) {
    const arg = args.shift() as string;
    if (arg === "-h" || arg === "--help") {
      result.help = true;
      continue;
    }
    if (arg === "-f" || arg === "--format") {
      const value = args.shift();
      if (value === "markdown" || value === "sarif" || value === "json") result.format = value;
      else throw new Error(`invalid format: ${value ?? "(missing)"}`);
      continue;
    }
    if (arg === "-c" || arg === "--config") {
      const value = args.shift();
      if (!value) throw new Error("--config requires a value");
      result.configPath = value;
      continue;
    }
    if (arg === "--fail-severity") {
      const value = args.shift();
      if (!value || !isSeverity(value)) throw new Error(`invalid fail-severity: ${value ?? "(missing)"}`);
      result.failSeverity = value;
      continue;
    }
    if (arg.startsWith("-") && arg !== "-") throw new Error(`unknown option: ${arg}`);
    if (result.diffPath !== "") throw new Error("only one <diff-file> may be provided");
    result.diffPath = arg;
  }
  return result;
}

function loadConfig(parsed: ParsedArgs, io: CliIO): EngineConfig {
  let config: EngineConfig = {};
  if (parsed.configPath) {
    const raw = io.readFile(parsed.configPath);
    const parsedConfig = JSON.parse(raw) as EngineConfig;
    if (parsedConfig && typeof parsedConfig === "object") config = parsedConfig;
  }
  if (parsed.failSeverity) config = { ...config, failSeverity: parsed.failSeverity };
  return config;
}

function formatReport(report: AnalysisReport, format: OutputFormat): string {
  switch (format) {
    case "sarif":
      return renderSarifString(report);
    case "json":
      return JSON.stringify(report, null, 2);
    case "markdown":
      return renderMarkdown(report);
  }
}

/**
 * Run the CLI and return an exit code.
 *
 * Exit codes: `0` success/under threshold, `1` a finding meets the configured
 * fail severity, `2` usage or IO error.
 */
export function runCli(argv: readonly string[], io: CliIO = defaultIO()): number {
  let parsed: ParsedArgs;
  try {
    parsed = parseArgs(argv);
  } catch (error) {
    io.stderr(`error: ${(error as Error).message}`);
    io.stderr(USAGE);
    return 2;
  }

  if (parsed.help) {
    io.stdout(USAGE);
    return 0;
  }
  if (parsed.diffPath === "") {
    io.stderr("error: missing <diff-file>");
    io.stderr(USAGE);
    return 2;
  }

  let config: EngineConfig;
  try {
    config = loadConfig(parsed, io);
  } catch (error) {
    io.stderr(`error: cannot read config: ${(error as Error).message}`);
    return 2;
  }

  let diffText: string;
  try {
    diffText = parsed.diffPath === "-" ? io.readStdin() : io.readFile(parsed.diffPath);
  } catch (error) {
    io.stderr(`error: cannot read diff: ${(error as Error).message}`);
    return 2;
  }

  const report = new Analyzer(undefined, config).analyzeDiff(diffText);
  io.stdout(formatReport(report, parsed.format));

  const threshold = config.failSeverity ?? "major";
  const exceeded = report.findings.some((item) => meetsSeverity(item.severity, threshold));
  return exceeded ? 1 : 0;
}

const invokedDirectly =
  typeof process !== "undefined" &&
  Array.isArray(process.argv) &&
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  process.exitCode = runCli(process.argv.slice(2));
}
