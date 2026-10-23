import type { AnalysisReport, Finding, Severity } from "../types.js";

/** Options controlling how a PR comment payload is assembled. */
export interface PrCommentOptions {
  /** Maximum number of findings shown in the top-findings list. */
  topN?: number;
  /** Findings below this severity are omitted from the comment. */
  minSeverity?: Severity;
  /** Heading text for the comment. */
  title?: string;
  /** Whether the full finding list is wrapped in a collapsed `<details>`. */
  collapseDetails?: boolean;
}

/**
 * A ready-to-post GitHub issue-comment payload.
 *
 * The engine never performs network calls; callers post `body` themselves via
 * `POST /repos/{owner}/{repo}/issues/{issue_number}/comments`.
 */
export interface PrCommentPayload {
  body: string;
  summary: AnalysisReport["summary"];
  topFindings: Finding[];
  detailsCollapsed: boolean;
}

const SEVERITY_RANK: Record<Severity, number> = {
  info: 0,
  minor: 1,
  major: 2,
  critical: 3,
};

function isAtLeast(severity: Severity, minimum: Severity): boolean {
  return SEVERITY_RANK[severity] >= SEVERITY_RANK[minimum];
}

function renderFindingLine(item: Finding): string {
  const location = item.line > 0 ? `${item.file}:${item.line}` : item.file;
  return `- **${item.severity}** \`${item.ruleId}\` — ${item.message} (\`${location}\`)`;
}

/**
 * Build a GitHub PR-comment payload containing a summary, the top findings,
 * and an optional collapsed full list.
 */
export function buildPrComment(
  report: AnalysisReport,
  options: PrCommentOptions = {},
): PrCommentPayload {
  const topN = options.topN ?? 5;
  const collapseDetails = options.collapseDetails ?? true;
  const title = options.title ?? "PR Quality Engine";

  const relevant = options.minSeverity
    ? report.findings.filter((item) => isAtLeast(item.severity, options.minSeverity as Severity))
    : report.findings;

  const topFindings = relevant.slice(0, topN);
  const { summary } = report;

  const body: string[] = [];
  body.push(`## ${title}`);
  body.push("");
  body.push(
    `**Score:** ${summary.score}/100 · **Findings:** ${summary.totalFindings} ` +
      `(critical ${summary.bySeverity.critical}, major ${summary.bySeverity.major}, ` +
      `minor ${summary.bySeverity.minor}, info ${summary.bySeverity.info})`,
  );
  body.push("");

  if (relevant.length === 0) {
    body.push("No findings at the configured threshold. Nice work.");
    return { body: body.join("\n"), summary, topFindings, detailsCollapsed: collapseDetails };
  }

  body.push(`### Top ${topFindings.length} finding(s)`);
  body.push("");
  for (const item of topFindings) body.push(renderFindingLine(item));
  body.push("");

  const remaining = relevant.slice(topN);
  if (remaining.length > 0) {
    if (collapseDetails) {
      body.push("<details><summary>Show all findings</summary>");
      body.push("");
    }
    for (const item of remaining) body.push(renderFindingLine(item));
    body.push("");
    if (collapseDetails) {
      body.push("</details>");
      body.push("");
    }
  }

  return {
    body: body.join("\n"),
    summary,
    topFindings,
    detailsCollapsed: collapseDetails,
  };
}
