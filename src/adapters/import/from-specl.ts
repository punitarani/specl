import path from 'node:path';

import type { Criterion, Spec } from '../../model/spec.ts';
import { statementLines } from '../../model/statement.ts';

/** A spec turned into Markdown, or the reason it has to stay in its format. */
export type Converted = { markdown: string } | { reason: string };

/** The compiled intent path, which is from the root, written from the spec file's folder. */
function intentFrom(source: string, intent: string): string {
  const relative = path.posix.relative(path.posix.dirname(source), intent);
  return relative.startsWith('.') ? relative : `./${relative}`;
}

/** Why a criterion cannot be written as a Markdown rule without losing something. */
function criterionLoss(criterion: Criterion, specScope: readonly string[]): string | undefined {
  const { verify } = criterion;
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
  if (verify.kind === 'recipe') {
    const plain = verify.steps.every((step) => Object.keys(step).every((key) => key === 'run'));
    return plain && !verify.tier ? undefined : `${criterion.id} has a recipe with options`;
  }
  if (verify.kind !== 'test' || 'cases' in verify || 'caseSet' in verify) {
    return `${criterion.id} is verified by ${verify.kind === 'test' ? 'required cases' : verify.kind}`;
  }
  return undefined;
}

/** Why a spec cannot be written as Markdown without losing something, if it cannot. */
function specLoss(spec: Spec): string | undefined {
  if (Object.keys(spec.models ?? {}).length > 0 || Object.keys(spec.machines).length > 0) {
    return 'it declares models or machines';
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

function ruleOf(criterion: Criterion, source: string): string[] {
  const { verify } = criterion;
  const commands =
    verify.kind === 'recipe' ? verify.steps.map((step) => `Proof: \`${step.run}\``) : [];
  const tier = verify.kind === 'test' && verify.tier ? [`Tier: ${verify.tier}`] : [];
  const labels = criterion.labels?.length ? [`Labels: ${criterion.labels.join(', ')}`] : [];
  return [
    `### ${criterion.id.toLowerCase()}: ${criterion.title}`,
    '',
    sentenceOf(criterion),
    ...commands,
    ...tier,
    ...labels,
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
    ...(spec.owners ? [`owners: [${spec.owners.join(', ')}]`] : []),
    `code: [${spec.scope.join(', ')}]`,
    ...(spec.labels?.length ? [`labels: [${spec.labels.join(', ')}]`] : []),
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
