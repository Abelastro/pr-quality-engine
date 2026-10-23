import { SEVERITY_ORDER, type AnalysisReport, type Finding, type Severity } from "../types.js";

function titleCase(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function groupBySeverity(findings: readonly Finding[]): Map<Severity, Finding[]> {
  const groups = new Map<Severity, Finding[]>();
  for (const severity of [...SEVERITY_ORDER].reverse()) groups.set(severity, []);
  for (const item of findings) groups.get(item.severity)?.push(item);
  return groups;
}

function renderFinding(item: Finding): string {
  const location = item.line > 0 ? `${item.file}:${item.line}` : item.file;
  const lines = [`- **\`${item.ruleId}\`** — ${item.message}`, `  - Location: \`${location}\``];
  if (item.evidence) lines.push(`  - Evidence: \`${item.evidence.replace(/`/g, "'")}\``);
  if (item.suggestion) lines.push(`  - Suggestion: ${item.suggestion}`);
  return lines.join("\n");
}

/**
 * Render an analysis report as a Markdown document grouped by severity, with a
 * summary table and per-file sections.
 */
export function renderMarkdown(report: AnalysisReport): string {
  const { summary, findings } = report;
  const out: string[] = [];

  out.push("# PR Quality Report");
  out.push("");
  out.push(`**Score:** ${summary.score}/100`);
  out.push("");
  out.push("| Severity | Count |");
  out.push("| --- | ---: |");
  for (const severity of [...SEVERITY_ORDER].reverse()) {
    out.push(`| ${titleCase(severity)} | ${summary.bySeverity[severity]} |`);
  }
  out.push(`| **Total** | **${summary.totalFindings}** |`);
  out.push("");
  out.push(
    `Files analyzed: ${summary.filesAnalyzed} · Files with findings: ${summary.filesWithFindings}`,
  );
  out.push("");

  if (findings.length === 0) {
    out.push("No findings. Lookin' clean.");
    out.push("");
    return out.join("\n");
  }

  const groups = groupBySeverity(findings);
  for (const severity of [...SEVERITY_ORDER].reverse()) {
    const group = groups.get(severity) ?? [];
    if (group.length === 0) continue;
    out.push(`## ${titleCase(severity)} (${group.length})`);
    out.push("");
    for (const item of group) out.push(renderFinding(item));
    out.push("");
  }

  out.push("## Findings by file");
  out.push("");
  const byFile = new Map<string, Finding[]>();
  for (const item of findings) {
    const list = byFile.get(item.file);
    if (list) list.push(item);
    else byFile.set(item.file, [item]);
  }
  for (const [file, items] of byFile) {
    out.push(`### \`${file}\` (${items.length})`);
    out.push("");
    for (const item of items) {
      const suffix = item.line > 0 ? `:${item.line}` : "";
      out.push(`- ${item.severity} — \`${item.ruleId}\`${suffix}`);
    }
    out.push("");
  }

  return out.join("\n");
}
