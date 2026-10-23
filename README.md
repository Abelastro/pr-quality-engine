# pr-quality-engine

A deterministic, offline engine for reviewing pull requests. It parses a unified
diff, runs 17 review rules across complexity, test quality, security, and test
coverage, then reports findings as Markdown, SARIF, or JSON.

Built for teams that want objective, reproducible review signals in CI — and for
reviewers who want a second pair of eyes that never gets tired.

## Why this exists

Human review is inconsistent: the same diff gets different feedback depending on
who reviews it and when. Automated linters catch style, but miss the things that
actually cause incidents — tautological tests, skipped assertions, hardcoded
secrets, and behavior changes shipped without tests.

This engine focuses on **review judgment**, not formatting:

- Is the change actually tested?
- Do the tests assert anything meaningful?
- Does the diff introduce a security risk?
- Is complexity creeping up in a file that already changed?

## Features

- **Unified diff parser** — handles new/deleted/renamed files, binary markers,
  multi-hunk diffs, and `\ No newline at end of file`.
- **17 rules** across four categories (see below).
- **Three output formats** — Markdown for humans, SARIF for code scanning, JSON
  for tooling.
- **GitHub PR comment payload** — ready-to-post comment body with severity
  summary and inline-able finding locations.
- **Severity thresholds** — exit non-zero when a finding meets `--fail-severity`.
- **Configurable** — enable/disable rules, set thresholds, tune the coverage
  ratio via a JSON config file.
- **Zero network calls** — fully offline and deterministic.
- **No runtime dependencies.**

## Rules

### Complexity

| Rule | Detects |
| --- | --- |
| `complexity-long-function` | Functions above a configurable length |
| `complexity-deep-nesting` | Nesting depth beyond the limit |
| `complexity-high-branch` | Excessive branching / cyclomatic pressure |

### Tests

| Rule | Detects |
| --- | --- |
| `test-skip` | `.skip`, `xit`, `@Ignore`, and focused `.only` tests |
| `test-no-assertion` | Test blocks with no assertions |
| `test-tautology` | `expect(true).toBe(true)` and equivalent assertions |
| `test-sleep` | Sleep/timeout-based waits that cause flakiness |
| `test-todo` | `.todo` placeholders left in the suite |
| `test-snapshot-only` | Tests that only assert on snapshots |
| `test-empty-catch` | Empty catch blocks that swallow failures |
| `test-weak-name` | Vague test names that do not describe behavior |
| `test-missing-describe` | Test files without a top-level `describe` |
| `untested-change` | Source changes with no accompanying test changes |

### Security

| Rule | Detects |
| --- | --- |
| `security-hardcoded-secret` | Hardcoded passwords, API keys, tokens, AWS keys |
| `security-eval` | `eval` / `new Function` usage |
| `security-command-injection` | `exec`/`spawn` with interpolated input |
| `security-sql-injection` | SQL built by string interpolation |

## Installation

```bash
git clone https://github.com/Abelastro/pr-quality-engine.git
cd pr-quality-engine
npm install
npm run build
```

## Usage

```bash
# Markdown report
prqe analyze changes.diff

# Read the diff from stdin
git diff origin/main...HEAD | prqe analyze -

# SARIF for GitHub code scanning
prqe analyze changes.diff --format sarif > results.sarif

# JSON for custom tooling
prqe analyze changes.diff --format json

# Fail the build on major or worse findings
prqe analyze changes.diff --fail-severity major
```

### Config

```json
{
  "failSeverity": "major",
  "rules": {
    "test-sleep": { "enabled": false },
    "untested-change": { "minimumRatio": 0.5 }
  }
}
```

```bash
prqe analyze changes.diff --config prqe.config.json
```

### Exit codes

| Code | Meaning |
| --- | --- |
| `0` | No findings at or above the fail severity |
| `1` | A finding meets the configured fail severity |
| `2` | Usage or IO error |

### CI example

```yaml
- name: PR quality
  run: |
    npm ci
    npm run build
    git diff origin/${{ github.base_ref }}...HEAD | \
      node dist/cli.js analyze - --fail-severity major --format markdown
```

## Project layout

```
pr-quality-engine/
├── src/
│   ├── analyzer/diff.ts       # Unified diff parser
│   ├── analyzer/engine.ts     # Rule execution + report assembly
│   ├── rules/                 # 17 rules across 4 categories
│   ├── report/renderer.ts     # Markdown/JSON rendering
│   ├── report/sarif.ts        # SARIF 2.1.0 output
│   ├── github/comment.ts      # PR comment payload builder
│   ├── cli.ts                 # CLI entry point
│   └── index.ts               # Library API
├── tests/                     # 91 vitest tests
└── examples/                  # Sample diffs
```

## Library usage

```ts
import { analyze, parseDiff } from "pr-quality-engine";

const files = parseDiff(diffText);
const report = analyze(files, { failSeverity: "major" });

console.log(report.findings);
```

## Testing

```bash
npm test
npm run typecheck
npm run coverage
```

## Design principles

- **Deterministic.** The same diff always produces the same report.
- **Offline.** No network, no LLM, no telemetry.
- **Explainable.** Every finding includes the rule, severity, location, evidence,
  and a concrete suggestion.
- **Diff-scoped.** Only added lines are analyzed, so the engine reports on what
  the PR introduces, not legacy debt.

## Limitations

- Heuristic rules operate on added lines, not full type information.
- The diff-scoped model cannot see cross-file data flow.
- Complexity limits are approximations, not a full cyclomatic analysis.

## License

MIT
