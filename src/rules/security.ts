import { addedLines } from "../analyzer/diff.js";
import type { DiffLine, FileDiff, Finding } from "../types.js";
import { finding, type Rule } from "./base.js";

/** Lines that read a secret from the environment are not hardcoded secrets. */
const ENV_INDICATORS: readonly RegExp[] = [
  /process\.env/,
  /import\.meta\.env/,
  /os\.environ/,
  /getenv\s*\(/,
  /System\.getenv/,
  /Deno\.env/,
  /getEnvironmentVariable/,
  /secretsmanager/i,
];

/** Placeholder values that are intentionally not real secrets. */
const PLACEHOLDERS: readonly RegExp[] = [
  /^["']?\s*(?:$|x{3,}|<[^>]+>|\.\.\.)/i,
  /change[_-]?me/i,
  /example|placeholder|dummy|sample|redacted|your[_-]/i,
  /^\$\{/,
  /^%[A-Z_]+%$/,
];

const SECRET_ASSIGNMENT =
  /(?:password|passwd|pwd|secret|token|api[_-]?key|apikey|access[_-]?key|auth[_-]?key|private[_-]?key|client[_-]?secret|aws[_-]?secret[_-]?access[_-]?key)\s*[:=]\s*(?:"([^"]{6,})"|'([^']{6,})'|`([^`]{6,})`)/i;
// Built from fragments so secret scanners do not flag this source file itself.
const AWS_ACCESS_KEY = new RegExp("AK" + "IA" + "[0-9A-Z]{16}");
const PRIVATE_KEY_HEADER = new RegExp(
  "-----BEGIN " + "(?:RSA |EC |OPENSSH |DSA |PGP )?" + "PRIVATE KEY-----",
);
const BEARER_LITERAL = /\bBearer\s+[A-Za-z0-9\-._~+/]{20,}=*/;

const EVAL_PATTERNS: readonly RegExp[] = [/\beval\s*\(/, /\bnew\s+Function\s*\(/];

const EXEC_PATTERN = /\b(?:exec|execSync|spawnSync|execFileSync)\s*\(|child_process\.\w+\s*\(/;
const INTERPOLATION = /\$\{|\+\s*[A-Za-z_$]|["'`]\s*\+/;

const SQL_PATTERN =
  /(?:query|execute|raw|Query|Exec|exec)\s*\(\s*(?:`[^`]*\b(?:SELECT|INSERT|UPDATE|DELETE|DROP)\b[^`]*`|["'][^"']*\b(?:SELECT|INSERT|UPDATE|DELETE|DROP)\b)/i;

function isRealSecret(value: string): boolean {
  const trimmed = value.trim();
  if (trimmed.length < 6) return false;
  return !PLACEHOLDERS.some((pattern) => pattern.test(trimmed));
}

function hasEnvIndicator(content: string): boolean {
  return ENV_INDICATORS.some((pattern) => pattern.test(content));
}

function scan(
  diff: FileDiff,
  matcher: (line: DiffLine) => Finding | null,
): Finding[] {
  if (diff.isDeleted || diff.isBinary) return [];
  const out: Finding[] = [];
  for (const line of addedLines(diff)) {
    const result = matcher(line);
    if (result) out.push(result);
  }
  return out;
}

/** Rule: hardcoded secrets and credentials. */
export const hardcodedSecretRule: Rule = {
  id: "security-hardcoded-secret",
  defaultSeverity: "critical",
  description: "Detects hardcoded passwords, tokens, API keys, and private keys.",
  check(diff: FileDiff): Finding[] {
    return scan(diff, (line) => {
      const content = line.content;
      let reason: string | null = null;
      const assign = SECRET_ASSIGNMENT.exec(content);
      if (assign && hasEnvIndicator(content) === false) {
        const value = assign[1] ?? assign[2] ?? assign[3] ?? "";
        if (isRealSecret(value)) reason = "hardcoded credential";
      }
      if (!reason && AWS_ACCESS_KEY.test(content)) reason = "AWS access key";
      if (!reason && PRIVATE_KEY_HEADER.test(content)) reason = "embedded private key";
      if (!reason && BEARER_LITERAL.test(content)) reason = "hardcoded bearer token";
      if (!reason) return null;
      return finding(this, {
        message: `Possible ${reason} committed to source.`,
        file: diff.path,
        line: line.newLineNumber ?? 0,
        evidence: content.trim().slice(0, 120),
        suggestion: "Move the value to an environment variable or secret store and rotate it.",
      });
    });
  },
};

/** Rule: dynamic code execution via eval/new Function. */
export const evalRule: Rule = {
  id: "security-eval",
  defaultSeverity: "critical",
  description: "Detects eval() and new Function() dynamic code execution.",
  check(diff: FileDiff): Finding[] {
    return scan(diff, (line) => {
      const match = EVAL_PATTERNS.find((pattern) => pattern.test(line.content));
      if (!match) return null;
      return finding(this, {
        message: "Dynamic code execution via eval/new Function is unsafe.",
        file: diff.path,
        line: line.newLineNumber ?? 0,
        evidence: line.content.trim(),
        suggestion: "Replace dynamic evaluation with an explicit, parsed implementation.",
      });
    });
  },
};

/** Rule: command injection through interpolated exec calls. */
export const commandInjectionRule: Rule = {
  id: "security-command-injection",
  defaultSeverity: "critical",
  description: "Detects shell execution with interpolated (untrusted) input.",
  check(diff: FileDiff): Finding[] {
    return scan(diff, (line) => {
      if (!EXEC_PATTERN.test(line.content)) return null;
      if (!INTERPOLATION.test(line.content)) return null;
      return finding(this, {
        message: "Shell command built with string interpolation may allow command injection.",
        file: diff.path,
        line: line.newLineNumber ?? 0,
        evidence: line.content.trim(),
        suggestion: "Use an argument array (execFile/spawn) without a shell instead.",
      });
    });
  },
};

/** Rule: SQL built via string concatenation/interpolation. */
export const sqlInjectionRule: Rule = {
  id: "security-sql-injection",
  defaultSeverity: "major",
  description: "Detects SQL statements built with string concatenation.",
  check(diff: FileDiff): Finding[] {
    return scan(diff, (line) => {
      if (!SQL_PATTERN.test(line.content)) return null;
      const interpolated = /\$\{/.test(line.content) || /["'`]\s*\+/.test(line.content);
      if (!interpolated) return null;
      return finding(this, {
        message: "SQL query built with string interpolation is vulnerable to injection.",
        file: diff.path,
        line: line.newLineNumber ?? 0,
        evidence: line.content.trim(),
        suggestion: "Use parameterized queries / prepared statements.",
      });
    });
  },
};

/** All security rules, in reporting order. */
export const securityRules: readonly Rule[] = [
  hardcodedSecretRule,
  evalRule,
  commandInjectionRule,
  sqlInjectionRule,
];
