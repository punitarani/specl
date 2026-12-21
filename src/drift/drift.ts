import type { ContractIndex } from '../compile/render-index.ts';
import type { Contract, CriterionEntry } from '../compile/types.ts';
import { globMatcher } from '../fs.ts';
import type { Config } from '../model/config.ts';
import type { DriftFinding, Link } from '../model/evidence.ts';
import { droppedCaseDrift } from './cases.ts';
import { finding } from './finding.ts';
import { weakenedPlans } from './weakened.ts';

export interface DriftInputs {
  contract: Contract;
  /** The index as it was at the base commit, when the generated directory existed there. */
  baseIndex: ContractIndex | undefined;
  /** Spec sources that already existed at the base commit. Used when there is no base index. */
  baseSources: ReadonlySet<string>;
  /** Root-relative files that differ from the base commit. */
  changed: readonly string[];
  links: ReadonlyMap<string, Link[]>;
  isTestFile: (file: string) => boolean;
  rules: Config['drift'];
}

const AUTOMATED = new Set(['test', 'property', 'model']);

function baseFingerprints(index: ContractIndex | undefined): Map<string, string> | undefined {
  return index
    ? new Map(index.specs.flatMap((spec) => spec.criteria.map((c) => [c.id, c.fingerprint])))
    : undefined;
}

/** How a criterion stands in this diff, before any finding is made. */
type Movement = 'quiet' | 'reworded' | 'still';

function movementOf(entry: CriterionEntry, inputs: DriftInputs): Movement {
  const changed = new Set(inputs.changed);
  const testsChanged = (inputs.links.get(entry.id) ?? []).some((link) => changed.has(link.file));
  const before = baseFingerprints(inputs.baseIndex)?.get(entry.id);
  const isNew = inputs.baseIndex !== undefined && before === undefined;
  if (testsChanged || isNew) {
    return 'quiet';
  }
  return before !== undefined && before !== entry.fingerprint ? 'reworded' : 'still';
}

function rewordedFinding(entry: CriterionEntry, inputs: DriftInputs): DriftFinding[] {
  return finding('criterion', inputs.rules.criterion, {
    criterion: entry.id,
    message: `${entry.id} changed, but none of the tests that name it did.`,
    files: [entry.source],
  });
}

/**
 * One finding per changed code file, naming every criterion that governs it and stood still. One
 * edit gives one finding, however many criteria share the scope.
 */
function scopeFindings(
  still: readonly CriterionEntry[],
  inputs: DriftInputs,
  code: string[],
): DriftFinding[] {
  const matchers = still.map((entry) => ({ id: entry.id, matches: globMatcher(entry.scope) }));
  return code.flatMap((file) => {
    const ids = matchers.filter(({ matches }) => matches(file)).map(({ id }) => id);
    if (ids.length === 0) {
      return [];
    }
    const named = ids.length === 1 ? { criterion: ids[0] } : { criteria: ids };
    const shown =
      ids.length > 5 ? `${ids.slice(0, 5).join(', ')} and ${ids.length - 5} more` : ids.join(', ');
    return finding('scope', inputs.rules.scope, {
      ...named,
      message: `Code governed by ${shown} changed, but ${ids.length === 1 ? 'the criterion and its tests did not' : 'none of those criteria or their tests did'}.`,
      files: [file],
    });
  });
}

/** A criterion that was active at the base and no longer demands the same thing. */
interface Weakened {
  id: string;
  /** The spec source that declares it now, or declared it at the base when it is gone. */
  source: string;
  /** Code it governs or governed that changed in this diff. */
  governed: string[];
}

type BaseCriterion = ContractIndex['specs'][number]['criteria'][number];

/** A reason excuses an amendment only when it is new in this diff. */
const hasNewReason = (before: BaseCriterion, now: CriterionEntry): boolean =>
  now.criterion.changeReason !== undefined && now.criterion.changeReason !== before.changeReason;

/**
 * Whether an active criterion was reworded, removed or made inactive. A new written reason is the
 * exception, and it is in the diff for a reviewer to read.
 */
function weakened(before: BaseCriterion, now: CriterionEntry | undefined): boolean {
  if (!now) {
    return true;
  }
  const unchanged = now.criterion.status === 'active' && now.fingerprint === before.fingerprint;
  return !unchanged && !hasNewReason(before, now);
}

/**
 * Active criteria of the base that were reworded, removed or made inactive, where code they govern
 * changed too. Adding a criterion or making a draft active is not listed: that asks for more.
 */
function weakenedCriteria(index: ContractIndex, inputs: DriftInputs, code: string[]): Weakened[] {
  const current = new Map(inputs.contract.criteria.map((entry) => [entry.id, entry]));
  return index.specs.flatMap((spec) =>
    spec.criteria.flatMap((before) => {
      const now = current.get(before.id);
      if (before.status !== 'active' || !weakened(before, now)) {
        return [];
      }
      const governed = code.filter(globMatcher([...before.scope, ...(now?.scope ?? [])]));
      const source = now?.source ?? spec.source ?? '';
      return governed.length > 0 ? [{ id: before.id, source, governed }] : [];
    }),
  );
}

function weakenedDrift(index: ContractIndex, inputs: DriftInputs, code: string[]): DriftFinding[] {
  const bySource = Map.groupBy(weakenedCriteria(index, inputs, code), (entry) => entry.source);
  return Array.from(bySource).flatMap(([source, entries]) => {
    const ids = entries.map((entry) => entry.id).join(', ');
    const governed = Array.from(new Set(entries.flatMap((entry) => entry.governed)));
    return finding('spec-with-code', inputs.rules.specWithCode, {
      message: `${ids} changed in ${source} together with code under ${entries.length === 1 ? 'its' : 'their'} scope. Land a change to an active criterion on its own so a person can review it.`,
      files: [source, ...governed],
    });
  });
}

/**
 * Without the base index nobody can tell which criteria changed. A spec source that already existed
 * at the base and changed together with code it governs is then reported as a whole.
 */
function changedSpecDrift(inputs: DriftInputs, code: string[]): DriftFinding[] {
  const changed = new Set(inputs.changed);
  return inputs.contract.specs.flatMap((spec) => {
    const governed = code.filter(
      globMatcher(spec.criteria.flatMap((criterion) => criterion.scope ?? spec.scope)),
    );
    const existed = spec.source !== undefined && inputs.baseSources.has(spec.source);
    if (!spec.source || !existed || !changed.has(spec.source) || governed.length === 0) {
      return [];
    }
    return finding('spec-with-code', inputs.rules.specWithCode, {
      message: `${spec.source} changed together with code it governs. Land a change to an active criterion on its own so a person can review it.`,
      files: [spec.source, ...governed],
    });
  });
}

const sameScope = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length && left.toSorted().join('\n') === right.toSorted().join('\n');

/**
 * Whether the scope is unchanged, or, for a rule of a Markdown plan, only widened: a plan names more
 * code as its steps are built, and governing more code never weakens a rule (ADR-035).
 */
const keptScope = (before: BaseCriterion, now: CriterionEntry): boolean =>
  sameScope(before.scope, now.scope) ||
  (now.source.endsWith('.md') && before.scope.every((glob) => now.scope.includes(glob)));

/** Labels the criterion carried at the base and carries no more: a label gate would now skip it. */
function lostLabels(before: BaseCriterion, now: CriterionEntry): string[] {
  // A Markdown plan's `step-<n>` labels come from its Build order, so renumbering steps is planning.
  const lost = (before.labels ?? []).filter(
    (label) => !now.labels.includes(label) && !/^step-\d+$/.test(label),
  );
  return lost.length > 0 ? [`stripped of label ${lost.join(', ')}`] : [];
}

/** What changed about a criterion that was active at the base, in words. Empty when nothing did. */
function amendments(before: BaseCriterion, now: CriterionEntry): string[] {
  return [
    ...(now.criterion.status === 'active' || (before.plan && now.criterion.planned)
      ? []
      : [`made ${now.criterion.status}`]),
    ...(now.fingerprint === before.fingerprint ? [] : ['reworded']),
    ...lostLabels(before, now),
    ...(keptScope(before, now)
      ? []
      : [
          `rescoped from ${before.scope.join(', ') || 'nothing'} to ${now.scope.join(', ') || 'nothing'}`,
        ]),
  ];
}

function amendedCriterion(
  before: BaseCriterion,
  now: CriterionEntry | undefined,
  inputs: DriftInputs,
): DriftFinding[] {
  const severity = inputs.rules.amended;
  if (!now) {
    // A Markdown rule cannot be deprecated first: its removal is a `weakened` warning (ADR-035).
    return before.plan
      ? []
      : finding('amended', severity, {
          criterion: before.id,
          message: `${before.id} was active and is gone. Deprecate it with a changeReason first, and remove it in a later change.`,
          files: [],
        });
  }
  const changes = amendments(before, now);
  if (changes.length === 0 || hasNewReason(before, now)) {
    return [];
  }
  return finding('amended', severity, {
    criterion: before.id,
    message: `${before.id} was ${changes.join(', ')} without a new changeReason. Say why in the criterion's changeReason.`,
    files: [now.source],
  });
}

function retitledCriterion(
  before: BaseCriterion,
  now: CriterionEntry | undefined,
  inputs: DriftInputs,
): DriftFinding[] {
  if (!now || now.criterion.title === before.title) {
    return [];
  }
  return finding('retitled', inputs.rules.retitled, {
    criterion: before.id,
    message: `${before.id} was retitled from "${before.title}" to "${now.criterion.title}".`,
    files: [now.source],
  });
}

/**
 * Active criteria of the base that were removed, made inactive, reworded or rescoped without a new
 * reason in the spec, and active criteria whose title changed. Code need not change for either.
 */
function amendedDrift(index: ContractIndex, inputs: DriftInputs): DriftFinding[] {
  const current = new Map(inputs.contract.criteria.map((entry) => [entry.id, entry]));
  return index.specs.flatMap((spec) =>
    spec.criteria
      .filter((before) => before.status === 'active')
      .flatMap((before) => {
        const now = current.get(before.id);
        return [
          ...amendedCriterion(before, now, inputs),
          ...retitledCriterion(before, now, inputs),
        ];
      }),
  );
}

/** Rules of Markdown specs that ask less than they did at the base (ADR-035). */
function weakenedPlanDrift(index: ContractIndex, inputs: DriftInputs): DriftFinding[] {
  const current = new Map(inputs.contract.criteria.map((entry) => [entry.id, entry]));
  return index.specs.flatMap((spec) =>
    weakenedPlans(spec.criteria, current, {
      severity: inputs.rules.weakened,
      source: spec.source ?? '',
    }),
  );
}

function specWithCodeDrift(inputs: DriftInputs, code: string[]): DriftFinding[] {
  return inputs.baseIndex
    ? weakenedDrift(inputs.baseIndex, inputs, code)
    : changedSpecDrift(inputs, code);
}

/**
 * Finds places where code and its criteria moved apart. Three deterministic rules, each of which
 * can be turned off, reported as a warning, or made a failure:
 *
 * - `scope`: code governed by a criterion changed, the criterion and its tests did not. One
 *   finding per changed file.
 * - `criterion`: a criterion changed, none of its tests did.
 * - `spec-with-code`: an active criterion was reworded, removed or made inactive in the same diff
 *   as code it governs.
 * - `amended`: an active criterion was removed, made inactive, reworded or rescoped without a new
 *   `changeReason`, whether or not code changed.
 * - `retitled`: the title of an active criterion changed.
 */
export function findDrift(inputs: DriftInputs): DriftFinding[] {
  const sources = new Set(inputs.contract.specs.map((spec) => spec.source));
  const code = inputs.changed.filter((file) => !inputs.isTestFile(file) && !sources.has(file));
  const watched = inputs.contract.criteria.filter(
    ({ criterion }) => criterion.status === 'active' && AUTOMATED.has(criterion.verify.kind),
  );
  const moved = Map.groupBy(watched, (entry) => movementOf(entry, inputs));
  const perCriterion = [
    ...(moved.get('reworded') ?? []).flatMap((entry) => rewordedFinding(entry, inputs)),
    ...scopeFindings(moved.get('still') ?? [], inputs, code),
  ];
  const amended = inputs.baseIndex
    ? [
        ...amendedDrift(inputs.baseIndex, inputs),
        ...droppedCaseDrift(inputs.baseIndex, inputs),
        ...weakenedPlanDrift(inputs.baseIndex, inputs),
      ]
    : [];
  return [...amended, ...perCriterion, ...specWithCodeDrift(inputs, code)];
}
