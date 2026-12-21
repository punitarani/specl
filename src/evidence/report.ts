import { table } from '../compile/markdown.ts';
import { kindLabel } from '../compile/render-spec.ts';
import {
  CRITERION_STATUSES,
  type CriterionResult,
  type CriterionStatus,
  type DriftFinding,
  type Evidence,
} from '../model/evidence.ts';
import type { Problem } from '../model/problem.ts';
import { failingStatuses } from './verdict.ts';

const SYMBOLS: Record<CriterionStatus, string> = {
  passed: '✓',
  failed: '✗',
  skipped: '✗',
  unlinked: '✗',
  linked: '○',
  unverified: '○',
  stale: '○',
  deferred: '·',
  draft: '·',
};

function location(problem: Problem): string {
  const line = problem.line === undefined ? '' : `:${problem.line}`;
  return problem.file ? `${problem.file}${line}: ` : '';
}

export function formatProblem(problem: Problem): string {
  return `${problem.severity} ${location(problem)}${problem.message} [${problem.code}]`;
}

export function formatDrift(finding: DriftFinding): string {
  const shown = finding.files.slice(0, 5).join(', ');
  const more = finding.files.length > 5 ? `, and ${finding.files.length - 5} more` : '';
  return `${finding.severity} ${finding.message} (${shown}${more}) [drift-${finding.rule}]`;
}

/** `12 criteria: 10 passed, 1 failed, 1 draft`, in a fixed status order. */
function formatSummary(evidence: Pick<Evidence, 'summary' | 'results'>): string {
  const counts = CRITERION_STATUSES.filter((status) => evidence.summary[status]).map(
    (status) => `${evidence.summary[status]} ${status}`,
  );
  const total = evidence.results.length;
  return `${total} ${total === 1 ? 'criterion' : 'criteria'}: ${counts.join(', ') || 'none'}`;
}

function resultLine(result: CriterionResult, width: number, failing: ReadonlySet<string>): string {
  const marker = failing.has(result.status) ? '✗' : SYMBOLS[result.status];
  const status = (result.state ?? result.status).padEnd(10);
  return `${marker} ${status} ${result.criterion.padEnd(width)}  ${result.title}\n    ${result.reason}`;
}

/** The gate result as plain text for a terminal or an agent transcript. */
export function formatEvidence(evidence: Evidence): string {
  const width = Math.max(0, ...evidence.results.map((result) => result.criterion.length));
  const failing = failingStatuses(evidence.strict);
  const sections = [
    evidence.results.map((result) => resultLine(result, width, failing)).join('\n'),
    evidence.problems.map(formatProblem).join('\n'),
    evidence.drift.map(formatDrift).join('\n'),
    formatSummary(evidence),
  ];
  return sections.filter(Boolean).join('\n\n');
}

function bullets(title: string, lines: string[]): string[] {
  return lines.length > 0 ? [`## ${title}`, lines.map((line) => `- ${line}`).join('\n')] : [];
}

/** The gate result as Markdown, ready to post on a pull request or attach to a CI run. */
export function renderReport(evidence: Evidence): string {
  const changes = evidence.dirty ? ' with uncommitted changes' : '';
  const commit = evidence.commit
    ? `Commit \`${evidence.commit.slice(0, 12)}\`${changes}`
    : 'Not committed yet';
  const mode = evidence.strict ? 'strict' : 'default';
  const rows = evidence.results.map((result) => [
    result.criterion,
    result.title,
    kindLabel(result.kind),
    `${SYMBOLS[result.status]} ${result.status}`,
    result.reason,
  ]);
  const parts = [
    `# specl gate: ${evidence.ok ? 'passed' : 'failed'}`,
    `${commit} · ${mode} mode · ${evidence.createdAt}`,
    `**${formatSummary(evidence)}**`,
    table(['Criterion', 'Title', 'Verified by', 'Status', 'Detail'], rows),
    ...bullets('Problems', evidence.problems.map(formatProblem)),
    ...bullets('Drift', evidence.drift.map(formatDrift)),
  ];
  return `${parts.join('\n\n')}\n`;
}
