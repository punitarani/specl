import type { CriterionEntry } from './compile/types.ts';
import { contextFor } from './context.ts';
import { changedSince, resolveBase } from './drift/git.ts';
import { formatDrift } from './evidence/report.ts';
import { globMatcher } from './fs.ts';
import { SpeclError } from './errors.ts';
import { runGate, type GateOptions } from './gate.ts';
import { compileContract } from './compile/contract.ts';
import type { CriterionResult, DriftFinding } from './model/evidence.ts';
import { statementLines } from './model/statement.ts';
import type { Project } from './project.ts';

/** A document a criterion links to, with the status its front matter declares. */
interface LinkedDoc {
  id: string;
  file?: string;
  status?: string;
}

/** Everything a reviewer needs about one criterion that governs a changed file. */
interface BriefCriterion {
  id: string;
  title: string;
  spec: string;
  source: string;
  statement: string[];
  rationale?: string;
  verdict: Pick<CriterionResult, 'status' | 'reason'> | undefined;
  tests: { file: string; line: number }[];
  docs: LinkedDoc[];
  changedFiles: string[];
}

/** The review brief for one diff: governing criteria, drift, and changed code nobody governs. */
export interface Brief {
  base: string;
  changed: string[];
  criteria: BriefCriterion[];
  drift: DriftFinding[];
  ungoverned: string[];
}

/** Changed files that are not code, so no criterion is expected to govern them. */
function notCode(project: Project): (file: string) => boolean {
  const { config } = project;
  return globMatcher([
    '**/*.{md,mdx,markdown,rst,adoc,txt}',
    ...config.docs,
    ...config.specs,
    `${config.outDir}/**`,
    `${config.attestationsDir}/**`,
  ]);
}

function linkedDocs(
  entry: CriterionEntry,
  docs: ReadonlyMap<string, string>,
  statuses: ReadonlyMap<string, string>,
): LinkedDoc[] {
  const { links } = entry.criterion;
  const ids = [...(links?.prd ?? []), ...(links?.adr ?? []), ...(links?.other ?? [])];
  return ids.map((id) => {
    const file = docs.get(id);
    const status = statuses.get(id);
    return { id, ...(file ? { file } : {}), ...(status ? { status } : {}) };
  });
}

/**
 * Builds the brief for the changes since `base`. It runs the gate in memory, so the verdicts are
 * the gate's own, and writes nothing.
 */
export async function buildBrief(project: Project, options: GateOptions = {}): Promise<Brief> {
  const base = await resolveBase(project.root, options.base ?? project.config.drift.base);
  if (!base) {
    throw new SpeclError('No base commit found. Pass --base <ref>.');
  }
  const { contract } = await compileContract(project);
  const evidence = await runGate(project, {
    ...options,
    base,
    runRecipes: false,
    skipGeneratedCheck: true,
  });
  const changed = await changedSince(project.root, base);
  const context = contextFor(changed, contract);
  const isNotCode = notCode(project);
  const results = new Map(evidence.results.map((result) => [result.criterion, result]));
  const criteria = context.criteria.map((entry): BriefCriterion => {
    const result = results.get(entry.id);
    const { rationale } = entry.criterion;
    return {
      id: entry.id,
      title: entry.criterion.title,
      spec: entry.specId,
      source: entry.source,
      statement: statementLines(entry.criterion),
      ...(rationale ? { rationale } : {}),
      verdict: result ? { status: result.status, reason: result.reason } : undefined,
      tests: (result?.links ?? []).map(({ file, line }) => ({ file, line })),
      docs: linkedDocs(entry, contract.docs, contract.docStatus),
      changedFiles: context.files
        .filter((file) => file.criteria.includes(entry.id))
        .map(({ file }) => file),
    };
  });
  const ungoverned = context.uncovered.filter((file) => !isNotCode(file));
  return { base, changed, criteria, drift: evidence.drift, ungoverned };
}

function criterionMarkdown(criterion: BriefCriterion): string {
  const verdict = criterion.verdict
    ? `${criterion.verdict.status}: ${criterion.verdict.reason}`
    : 'not judged';
  const docs = criterion.docs.map(
    (doc) => `${doc.id}${doc.status ? ` (${doc.status})` : ''}${doc.file ? ` ${doc.file}` : ''}`,
  );
  return [
    `### ${criterion.id} · ${criterion.title}`,
    ...criterion.statement.map((line) => `> ${line}`),
    ...(criterion.rationale ? [`- Why: ${criterion.rationale}`] : []),
    `- Verdict: ${verdict}`,
    `- Tests: ${criterion.tests.map((test) => `${test.file}:${test.line}`).join(', ') || 'none'}`,
    ...(docs.length > 0 ? [`- Documents: ${docs.join('; ')}`] : []),
    `- Changed here: ${criterion.changedFiles.join(', ')}`,
    `- Spec: ${criterion.source}`,
  ].join('\n');
}

const bytes = (text: string): number => Buffer.byteLength(text);

/**
 * The brief as Markdown, at most `maxBytes` long. Criteria that do not fit are left out by name,
 * so a reviewer knows what to ask for with `--json`.
 */
export function renderBrief(brief: Brief, maxBytes: number): string {
  const head = `# Review brief\n\n${brief.changed.length} files changed since ${brief.base.slice(0, 12)}. ${brief.criteria.length} criteria govern them.`;
  const tail = [
    ...(brief.drift.length > 0
      ? [`## Drift\n\n${brief.drift.map((finding) => `- ${formatDrift(finding)}`).join('\n')}`]
      : []),
    `## Changed code no criterion governs\n\n${brief.ungoverned.map((file) => `- ${file}`).join('\n') || 'None.'}`,
  ];
  const fixed = bytes([head, '## Criteria', ...tail].join('\n\n')) + 200;
  const shown: string[] = [];
  let used = fixed;
  for (const criterion of brief.criteria) {
    const text = criterionMarkdown(criterion);
    if (used + bytes(text) > maxBytes) {
      break;
    }
    shown.push(text);
    used += bytes(text) + 2;
  }
  const left = brief.criteria.slice(shown.length).map((criterion) => criterion.id);
  const omitted =
    left.length > 0
      ? [`Left out to stay under ${maxBytes} bytes: ${left.join(', ')}. Run with --json for all.`]
      : [];
  return `${[head, '## Criteria', ...(shown.length > 0 ? shown : ['None.']), ...omitted, ...tail].join('\n\n')}\n`;
}
