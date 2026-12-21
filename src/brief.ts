import type { Contract, CriterionEntry } from './compile/types.ts';
import {
  changedRuleBlocks,
  changedRules,
  changedRulesMarkdown,
  type ChangedRule,
} from './brief-rules.ts';
import { contextFor } from './context.ts';
import { indexAt } from './drift/base-index.ts';
import { changedSince, resolveBase } from './drift/git.ts';
import { formatDrift, formatProblem } from './evidence/report.ts';
import { globMatcher } from './fs.ts';
import { SpeclError } from './errors.ts';
import { runGate, type GateOptions } from './gate.ts';
import { compileContract } from './compile/contract.ts';
import type { CriterionResult, DriftFinding } from './model/evidence.ts';
import type { Problem } from './model/problem.ts';
import type { Links } from './model/spec.ts';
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
  /** Rules of Markdown specs whose wording changed, or that ask less than at the base. */
  rules: ChangedRule[];
  drift: DriftFinding[];
  /** The gate's problems, such as a spec that does not compile or a test that names no criterion. */
  problems: Problem[];
  ungoverned: string[];
}

/**
 * Changed files no criterion is expected to govern: documents, specs, generated output, and tests,
 * which prove criteria by naming them rather than by sitting in a scope.
 */
function notCode(project: Project): (file: string) => boolean {
  const { config } = project;
  return globMatcher([
    '**/*.{md,mdx,markdown,rst,adoc}',
    ...config.tests,
    ...config.docs,
    ...config.specs,
    `${config.outDir}/**`,
    `${config.attestationsDir}/**`,
  ]);
}

const linkIds = (links: Links | undefined): string[] => [
  ...(links?.prd ?? []),
  ...(links?.adr ?? []),
  ...(links?.other ?? []),
];

/** The documents a criterion rests on: its own links, or its spec's when it has none. */
function linkedDocs(entry: CriterionEntry, contract: Contract): LinkedDoc[] {
  const own = linkIds(entry.criterion.links);
  const spec = contract.specs.find((candidate) => candidate.id === entry.specId);
  const ids = own.length > 0 ? own : linkIds(spec?.links);
  const { docs, docStatus: statuses } = contract;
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
      docs: linkedDocs(entry, contract),
      changedFiles: context.files
        .filter((file) => file.criteria.includes(entry.id))
        .map(({ file }) => file),
    };
  });
  const ungoverned = context.uncovered.filter((file) => !isNotCode(file));
  return {
    base,
    changed,
    criteria,
    rules: changedRules(await indexAt(project, base), contract),
    drift: evidence.drift,
    problems: evidence.problems,
    ungoverned,
  };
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
 * Cuts `text` at a line end so it is at most `maxBytes` long, saying so. Only needed when the
 * problems, the drift findings or the ungoverned files alone exceed the limit.
 */
function cut(text: string, maxBytes: number): string {
  if (bytes(text) <= maxBytes) {
    return text;
  }
  const note = `\n\nCut to stay under ${maxBytes} bytes. Run with --json for all.\n`;
  const buffer = Buffer.from(text);
  const end = buffer.lastIndexOf(0x0a, maxBytes - bytes(note));
  return `${buffer.subarray(0, Math.max(end, 0)).toString()}${note}`;
}

/** Shows a prefix of `items` within the bytes left, counting each with the blank line before it. */
function fitting(items: readonly string[], room: { used: number; max: number }): number {
  let count = 0;
  while (count < items.length && room.used + bytes(items[count] ?? '') + 2 <= room.max) {
    room.used += bytes(items[count] ?? '') + 2;
    count += 1;
  }
  return count;
}

/**
 * The brief as Markdown, at most `maxBytes` long. The problems, drift and ungoverned files are kept
 * whole; changed rules, then criteria, fill what is left, and those that do not fit are left out
 * by name, so a reviewer knows what to ask for with `--json`.
 */
export function renderBrief(brief: Brief, maxBytes: number): string {
  const head = `# Review brief\n\n${brief.changed.length} files changed since ${brief.base.slice(0, 12)}. ${brief.criteria.length} criteria govern them.`;
  const tail = [
    ...(brief.problems.length > 0
      ? [
          `## Problems\n\n${brief.problems.map((problem) => `- ${formatProblem(problem)}`).join('\n')}`,
        ]
      : []),
    ...(brief.drift.length > 0
      ? [`## Drift\n\n${brief.drift.map((finding) => `- ${formatDrift(finding)}`).join('\n')}`]
      : []),
    `## Changed code no criterion governs\n\n${brief.ungoverned.map((file) => `- ${file}`).join('\n') || 'None.'}`,
  ];
  const rules = changedRuleBlocks(brief.rules);
  const texts = brief.criteria.map(criterionMarkdown);
  const leftOut = (ids: readonly string[]): string[] =>
    ids.length > 0
      ? [`Left out to stay under ${maxBytes} bytes: ${ids.join(', ')}. Run with --json for all.`]
      : [];
  const assemble = (ruleCount: number, count: number): string => {
    const changed = changedRulesMarkdown(
      rules.length,
      rules.slice(0, ruleCount).map((rule) => rule.text),
      leftOut(rules.slice(ruleCount).map((rule) => rule.id)),
    );
    const omitted = leftOut(brief.criteria.slice(count).map((criterion) => criterion.id));
    const shown = texts.length === 0 ? ['None.'] : texts.slice(0, count);
    return `${[head, '## Criteria', ...shown, ...omitted, ...changed, ...tail].join('\n\n')}\n`;
  };
  const all = assemble(rules.length, texts.length);
  if (bytes(all) <= maxBytes) {
    return all;
  }
  // Showing more only shortens the lists of what is left out, so this sum never undercounts.
  const room = { used: bytes(assemble(0, 0)), max: maxBytes };
  const ruleCount = fitting(
    rules.map((rule) => rule.text),
    room,
  );
  return cut(assemble(ruleCount, fitting(texts, room)), maxBytes);
}
