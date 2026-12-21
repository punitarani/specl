import path from 'node:path';

import type { Criterion, Spec } from '../../model/spec.ts';
import { statementLines } from '../../model/statement.ts';

/** A spec turned into Markdown, or the reason it has to stay in its format. */
export type Converted = { markdown: string } | { reason: string };

type Break = NonNullable<Criterion['breaks']>[number];

type RecipeStep = Extract<Criterion['verify'], { kind: 'recipe' }>['steps'][number];

/** The compiled intent path, which is from the root, written from the spec file's folder. */
function intentFrom(source: string, intent: string): string {
  const relative = path.posix.relative(path.posix.dirname(source), intent);
  const written = relative.startsWith('.') ? relative : `./${relative}`;
  return /^[\w./-]+$/.test(written) ? written : JSON.stringify(written);
}

/**
 * A list as YAML front matter. JSON is YAML, and its quotes keep `@team`, `**` and `{a,b}`, which
 * are YAML syntax when bare, as the text they are.
 */
const yamlList = (values: readonly string[]): string => JSON.stringify(values);

/** A recipe step that `` Proof: `command` `` holds whole: a command and the defaults, no more. */
function plainStep(step: RecipeStep): boolean {
  const { exitCode, stdoutIncludes, stdoutMatches } = step.expect;
  return (
    step.name === undefined &&
    step.timeoutMs === 60_000 &&
    exitCode === 0 &&
    stdoutIncludes === undefined &&
    stdoutMatches === undefined &&
    !step.run.includes('`')
  );
}

/** A Break as its `Break:` line, or `undefined` when one line cannot hold it. */
function breakLine(plant: Break): string | undefined {
  if ('patch' in plant) {
    return /^\S+\.(?:patch|diff)$/.test(plant.patch) ? `Break: ${plant.patch}` : undefined;
  }
  const fits =
    !/\s/.test(plant.file) && [plant.from, plant.to].every((text) => !/[`\r\n]/.test(text));
  return fits ? `Break: ${plant.file} \`${plant.from}\` -> \`${plant.to}\`` : undefined;
}

/** Why the way a criterion is verified cannot be written as Proof lines, if it cannot. */
function verifyLoss(criterion: Criterion): string | undefined {
  const { verify, id } = criterion;
  if (verify.kind === 'recipe') {
    return verify.steps.every(plainStep) && !verify.tier
      ? undefined
      : `${id} has a recipe with options`;
  }
  if (verify.kind !== 'test' || 'cases' in verify || 'caseSet' in verify) {
    return `${id} is verified by ${verify.kind === 'test' ? 'required cases' : verify.kind}`;
  }
  return verify.level ? `${id} has a test level` : undefined;
}

/** Why a criterion cannot be written as a Markdown rule without losing something. */
function criterionLoss(criterion: Criterion, specScope: readonly string[]): string | undefined {
  if (criterion.status !== 'active') {
    return `${criterion.id} is ${criterion.status}`;
  }
  const ownScope =
    criterion.scope && criterion.scope.join('\n') !== specScope.join('\n')
      ? criterion.scope
      : undefined;
  const extras = [ownScope, criterion.links, criterion.rationale, criterion.notes];
  if (extras.some((extra) => extra !== undefined)) {
    return `${criterion.id} has its own scope, links, rationale or notes`;
  }
  const planning = [criterion.examples, criterion.restsOn, criterion.planned];
  if (planning.some((field) => field !== undefined)) {
    return `${criterion.id} has examples, decisions it rests on or a planned step`;
  }
  if ((criterion.breaks ?? []).some((plant) => breakLine(plant) === undefined)) {
    return `${criterion.id} has a Break that one line cannot hold`;
  }
  return verifyLoss(criterion);
}

/** Why a spec cannot be written as Markdown without losing something, if it cannot. */
function specLoss(spec: Spec): string | undefined {
  if (Object.keys(spec.models ?? {}).length > 0 || Object.keys(spec.machines).length > 0) {
    return 'it declares models or machines';
  }
  const planning = [spec.decisions, spec.interfaces, spec.buildOrder, spec.questions];
  if (planning.some((field) => field !== undefined)) {
    return 'it has decisions, interfaces, a build order or open questions';
  }
  return spec.criteria
    .map((criterion) => criterionLoss(criterion, spec.scope))
    .find((loss) => loss !== undefined);
}

/** `Given a, when b, then c.` from the clause lines. */
function sentenceOf(criterion: Criterion): string {
  const lines = statementLines(criterion);
  const joined = lines
    .map((line, index) => (index === 0 ? line : line.charAt(0).toLowerCase() + line.slice(1)))
    .join(', ');
  return /[.!?]$/.test(joined) ? joined : `${joined}.`;
}

/** The field lines of a rule: its Proofs, tier, Risk, Breaks and labels. */
function fieldLines(criterion: Criterion): string[] {
  const { verify } = criterion;
  const tests = 'proof' in verify ? (verify.proof ?? []) : [];
  const proofs =
    verify.kind === 'recipe'
      ? verify.steps.map((step) => `Proof: \`${step.run}\``)
      : tests.map((proof) => `Proof: ${proof}`);
  return [
    ...proofs,
    ...(verify.kind === 'test' && verify.tier ? [`Tier: ${verify.tier}`] : []),
    ...(criterion.risk ? [`Risk: ${criterion.risk}`] : []),
    ...(criterion.breaks ?? []).flatMap((plant) => breakLine(plant) ?? []),
    ...(criterion.labels?.length ? [`Labels: ${criterion.labels.join(', ')}`] : []),
  ];
}

function ruleOf(criterion: Criterion, source: string): string[] {
  return [
    `### ${criterion.id.toLowerCase()}: ${criterion.title}`,
    '',
    sentenceOf(criterion),
    ...fieldLines(criterion),
    `Reason: converted from ${source} by specl import, wording unchanged.`,
    '',
  ];
}

/**
 * A 0.x spec as a Markdown spec with the same criterion IDs (ADR-027, ADR-028): each criterion
 * becomes a rule whose heading is its ID, so tests that carry the ID stay linked. A spec with
 * anything Markdown cannot hold, such as a model or a draft criterion, is left as it is.
 */
export function specToMarkdown(spec: Spec, source: string): Converted {
  const loss = specLoss(spec);
  if (loss) {
    return { reason: loss };
  }
  const front = [
    '---',
    `spec: ${spec.id}`,
    ...(spec.owners ? [`owners: ${yamlList(spec.owners)}`] : []),
    `code: ${yamlList(spec.scope)}`,
    ...(spec.labels?.length ? [`labels: ${yamlList(spec.labels)}`] : []),
    ...(spec.links ? [`links: ${JSON.stringify(spec.links)}`] : []),
    ...(spec.intent ? [`intent: ${intentFrom(source, spec.intent)}`] : []),
    '---',
  ];
  const outOfScope = spec.outOfScope?.length
    ? [`Out of scope: ${spec.outOfScope.join('; ')}.`]
    : [];
  const lines = [
    ...front,
    '',
    `# ${spec.title}`,
    ...(spec.summary || outOfScope.length > 0
      ? ['', ...(spec.summary ? [spec.summary] : []), ...outOfScope]
      : []),
    '',
    '## Rules',
    '',
    ...spec.criteria.flatMap((criterion) => ruleOf(criterion, source)),
  ];
  return { markdown: `${lines.join('\n').trimEnd()}\n` };
}
