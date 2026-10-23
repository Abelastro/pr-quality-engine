import type { AnalysisReport, Finding, Severity } from "../types.js";
import { createDefaultRegistry, ENGINE_VERSION } from "../analyzer/engine.js";
import type { Rule } from "../rules/base.js";

/** A subset of the SARIF 2.1.0 model sufficient for GitHub code scanning. */
export interface SarifLog {
  version: "2.1.0";
  $schema: string;
  runs: SarifRun[];
}

export interface SarifRun {
  tool: {
    driver: {
      name: string;
      version: string;
      informationUri: string;
      rules: SarifRule[];
    };
  };
  results: SarifResult[];
}

export interface SarifRule {
  id: string;
  name: string;
  shortDescription: { text: string };
  defaultConfiguration: { level: SarifLevel };
}

export interface SarifResult {
  ruleId: string;
  level: SarifLevel;
  message: { text: string };
  locations: SarifLocation[];
  properties?: Record<string, unknown>;
}

export interface SarifLocation {
  physicalLocation: {
    artifactLocation: { uri: string };
    region?: { startLine: number };
  };
}

export type SarifLevel = "error" | "warning" | "note";

/** Map an engine severity onto a SARIF result level. */
export function severityToSarifLevel(severity: Severity): SarifLevel {
  switch (severity) {
    case "critical":
    case "major":
      return "error";
    case "minor":
      return "warning";
    case "info":
      return "note";
  }
}

function toResult(item: Finding): SarifResult {
  const region = item.line > 0 ? { startLine: item.line } : undefined;
  const result: SarifResult = {
    ruleId: item.ruleId,
    level: severityToSarifLevel(item.severity),
    message: { text: item.message },
    locations: [
      {
        physicalLocation: {
          artifactLocation: { uri: item.file },
          ...(region ? { region } : {}),
        },
      },
    ],
  };
  const properties: Record<string, unknown> = { severity: item.severity };
  if (item.evidence) properties["evidence"] = item.evidence;
  if (item.suggestion) properties["suggestion"] = item.suggestion;
  result.properties = properties;
  return result;
}

function rulesFromRegistry(report: AnalysisReport, rules: readonly Rule[]): SarifRule[] {
  const used = new Set(report.findings.map((item) => item.ruleId));
  return rules
    .filter((rule) => used.has(rule.id))
    .map((rule) => ({
      id: rule.id,
      name: rule.id,
      shortDescription: { text: rule.description },
      defaultConfiguration: { level: severityToSarifLevel(rule.defaultSeverity) },
    }));
}

/**
 * Build a SARIF 2.1.0 log from an analysis report.
 *
 * @param report - The analysis report to convert.
 * @param opts.name - Tool name and reporting URI (defaults to pr-quality-engine).
 */
export function renderSarif(
  report: AnalysisReport,
  opts: { name?: string; informationUri?: string; registry?: Rule[] } = {},
): SarifLog {
  const name = opts.name ?? "pr-quality-engine";
  const informationUri = opts.informationUri ?? "https://github.com/example/pr-quality-engine";
  const rules = opts.registry ?? createDefaultRegistry().list();
  return {
    version: "2.1.0",
    $schema:
      "https://raw.githubusercontent.com/oasis-tcs/sarif-spec/master/Schemata/sarif-schema-2.1.0.json",
    runs: [
      {
        tool: {
          driver: {
            name,
            version: ENGINE_VERSION,
            informationUri,
            rules: rulesFromRegistry(report, rules),
          },
        },
        results: report.findings.map(toResult),
      },
    ],
  };
}

/** Serialize a SARIF log to pretty-printed JSON. */
export function renderSarifString(report: AnalysisReport): string {
  return JSON.stringify(renderSarif(report), null, 2);
}
