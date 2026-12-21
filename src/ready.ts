import type { CriterionEntry } from './compile/types.ts';
import { isNumberedId } from './model/ids.ts';
import { error, warning, type Problem } from './model/problem.ts';
import type { Spec } from './model/spec.ts';

/** A spec past either limit is two capabilities and should be split (ADR-032). */
const MAX_LINES = 300;
const MAX_RULES = 30;

/**
 * Words that usually hide a requirement nobody can test. Requirements-smell detection of this
 * kind is right about 59% of the time (Femmer et al.), so these only ever warn.
 */
const VAGUE = [
  'fast',
  'quickly',
  'robust',
  'gracefully',
  'user-friendly',
  'intuitive',
  'seamless',
  'appropriate',
  'appropriately',
  'efficient',
  'efficiently',
  'flexible',
  'scalable',
  'reasonable',
  'as needed',
  'if possible',
  'etc.',
  'and so on',
];

const VAGUE_WORD = new RegExp(
  `(?<![\\w-])(?:${VAGUE.map((word) => word.replaceAll('.', '\\.')).join('|')})(?![\\w-])`,
  'i',
);

const where = (spec: Spec, criterion?: string) => ({
  file: spec.source ?? '',
  ...(criterion ? { criterion } : {}),
});

/** A test rule with no Proof and no planned step. A 0.x ID may be linked by a test name instead. */
function lacksProof({ criterion, id }: CriterionEntry): boolean {
  const proof = 'proof' in criterion.verify && criterion.verify.proof;
  return criterion.verify.kind === 'test' && !proof && !criterion.planned && !isNumberedId(id);
}

/** What a rule lacks to be built: a Proof, and a Break when it is high risk. */
function ruleProblems(spec: Spec, entry: CriterionEntry): Problem[] {
  const { criterion, id } = entry;
  const problems: Problem[] = [];
  const at = where(spec, id);
  if (lacksProof(entry)) {
    problems.push(
      error('ready-no-proof', `${id} has no Proof. Name a test, a command, or a planned step.`, at),
    );
  }
  if (criterion.risk === 'high' && !criterion.breaks) {
    // A Break edits code, which a planned rule does not have yet: it is due when the step is built.
    const report = criterion.status === 'draft' ? warning : error;
    problems.push(report('ready-no-break', `${id} is high risk and has no Break.`, at));
  }
  const vague = VAGUE_WORD.exec(criterion.text ?? criterion.shall ?? '');
  if (vague) {
    problems.push(warning('ready-vague', `${id} says "${vague[0]}". Say what is measured.`, at));
  }
  return problems;
}

/** Decisions a rule rests on that the spec does not declare. */
function unknownDecisions(spec: Spec, entry: CriterionEntry): Problem[] {
  const known = new Set((spec.decisions ?? []).map((decision) => decision.id));
  return (entry.criterion.restsOn ?? [])
    .filter((name) => !known.has(name))
    .map((name) =>
      error(
        'ready-decision-unknown',
        `${entry.id} rests on "${name}", which is not a decision in this spec.`,
        where(spec, entry.id),
      ),
    );
}

/** Declared decisions a rule rests on that are not decided yet. */
function openDecisions(spec: Spec, entry: CriterionEntry): Problem[] {
  const names = new Set(entry.criterion.restsOn ?? []);
  return (spec.decisions ?? [])
    .filter((decision) => names.has(decision.id) && !decision.decided)
    .map((decision) =>
      error(
        'ready-decision-open',
        `${entry.id} rests on "${decision.title}", which is not decided.`,
        where(spec, entry.id),
      ),
    );
}

/**
 * What makes a Markdown spec inconsistent, whether or not it is ready: a step that names a rule
 * the spec does not have, a planned rule no step builds, a decision a rule names but nobody wrote.
 * The compile, and so the gate, reports these as errors.
 */
export function structureProblems(spec: Spec, entries: readonly CriterionEntry[]): Problem[] {
  return [
    ...buildOrderProblems(spec, entries),
    ...entries.flatMap((entry) => unknownDecisions(spec, entry)),
  ];
}

/** Steps that name rules the spec does not have, and planned rules that no step builds. */
function buildOrderProblems(spec: Spec, entries: readonly CriterionEntry[]): Problem[] {
  const ids = new Set(entries.map((entry) => entry.id));
  const steps = spec.buildOrder ?? [];
  const unknown = steps.flatMap((step) =>
    step.rules
      .filter((rule) => !ids.has(rule))
      .map((rule) =>
        error(
          'ready-step-unknown-rule',
          `Step ${step.step} names ${rule}, which is not a rule in this spec.`,
          where(spec),
        ),
      ),
  );
  const unplaced = entries.flatMap((entry) => {
    const step = entry.criterion.planned?.step;
    const placed = steps.some(
      (candidate) => candidate.step === step && candidate.rules.includes(entry.id),
    );
    return step === undefined || placed
      ? []
      : [
          error(
            'ready-not-in-build-order',
            `${entry.id} is planned for step ${step}, which does not list it.`,
            where(spec, entry.id),
          ),
        ];
  });
  return [...unknown, ...unplaced];
}

/** Every check of `specl ready` on one spec, given the number of lines in its source. */
export function readyProblems(
  spec: Spec,
  entries: readonly CriterionEntry[],
  lines: number,
): Problem[] {
  const blocking = (spec.questions ?? [])
    .filter((question) => question.blocking && !question.resolved)
    .map((question) =>
      error(
        'ready-question-blocking',
        `Open question blocks the build: ${question.text}`,
        where(spec),
      ),
    );
  const size =
    lines > MAX_LINES || entries.length > MAX_RULES
      ? [
          error(
            'ready-too-large',
            `${spec.id} has ${lines} lines and ${entries.length} rules; the limit is ${MAX_LINES} lines and ${MAX_RULES} rules. Split it.`,
            where(spec),
          ),
        ]
      : [];
  return [
    ...entries.flatMap((entry) => [...ruleProblems(spec, entry), ...openDecisions(spec, entry)]),
    ...blocking,
    ...size,
  ];
}
