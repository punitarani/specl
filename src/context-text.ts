import { kindLabel } from './compile/render-spec.ts';
import type { Contract, CriterionEntry } from './compile/types.ts';
import { statementLines } from './model/statement.ts';
import type { Spec } from './model/spec.ts';

type Break = NonNullable<CriterionEntry['criterion']['breaks']>[number];

const breakLine = (plant: Break): string =>
  'patch' in plant
    ? `Break: ${plant.patch}`
    : `Break: ${plant.file} \`${plant.from}\` -> \`${plant.to}\``;

/** Whether one of the rule's Breaks edits one of `files`: such rules come first (ADR-036). */
const breaksAny = (entry: CriterionEntry, files: ReadonlySet<string>): boolean =>
  (entry.criterion.breaks ?? []).some((plant) => 'file' in plant && files.has(plant.file));

/** The titles of the decisions a rule rests on, from its spec. */
function restsOn(entry: CriterionEntry, spec: Spec | undefined): string[] {
  const decisions = spec?.decisions ?? [];
  return (entry.criterion.restsOn ?? []).map(
    (id) => decisions.find((decision) => decision.id === id)?.title ?? id,
  );
}

/** One rule: ID, title, statement, Proof, Break and the decisions it rests on. */
function ruleText(entry: CriterionEntry, spec: Spec | undefined): string {
  const { criterion } = entry;
  const status = criterion.status === 'active' ? '' : `, ${criterion.status}`;
  const proofs = 'proof' in criterion.verify ? (criterion.verify.proof ?? []) : [];
  const decisions = restsOn(entry, spec);
  return [
    `${entry.id}  ${criterion.title} (${kindLabel(criterion.verify.kind)}${status})`,
    ...statementLines(criterion).map((line) => `    ${line}`),
    ...proofs.map((proof) => `    Proof: ${proof}`),
    ...(criterion.breaks ?? []).map((plant) => `    ${breakLine(plant)}`),
    ...(decisions.length > 0 ? [`    Rests on: ${decisions.join('; ')}`] : []),
  ].join('\n');
}

/** A spec's open questions, once per spec. */
const openQuestions = (spec: Spec | undefined): string[] =>
  (spec?.questions ?? [])
    .filter((question) => !question.resolved)
    .map((question) => `    Open: ${question.text}`);

/**
 * The rules that govern some files, grouped by spec: the spec file and its open questions once, then
 * each rule, those whose Break edits one of the files first. Nothing else: no verdicts, no tests.
 */
export function contextText(
  criteria: readonly CriterionEntry[],
  contract: Contract,
  { files, prefix }: { files: readonly string[]; prefix: string },
): string[] {
  const named = new Set(files);
  const ordered = [
    ...criteria.filter((entry) => breaksAny(entry, named)),
    ...criteria.filter((entry) => !breaksAny(entry, named)),
  ];
  const bySpec = Map.groupBy(ordered, (entry) => entry.source);
  return Array.from(bySpec, ([source, entries]) => {
    const spec = contract.specs.find((candidate) => candidate.source === source);
    return [
      [`${prefix}${source}`, ...openQuestions(spec)].join('\n'),
      ...entries.map((entry) => ruleText(entry, spec)),
    ].join('\n\n');
  });
}

/** Every rule, one line each, with its status: what `context --all` prints. */
export function allRules(contract: Contract): string {
  return contract.criteria
    .map((entry) => `${entry.id}  ${entry.criterion.status}  ${entry.criterion.title}`)
    .join('\n');
}
