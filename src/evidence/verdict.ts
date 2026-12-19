import type { Contract, CriterionEntry } from '../compile/types.ts';
import type {
  Attestation,
  CriterionResult,
  CriterionStatus,
  Link,
  RecipeResult,
  TestCase,
} from '../model/evidence.ts';
import { findKnownIds } from '../model/ids.ts';
import type { Change } from './freshness.ts';

export interface VerdictInputs {
  contract: Contract;
  links: ReadonlyMap<string, Link[]>;
  /** Test results from JUnit reports. Empty when none were supplied. */
  tests: readonly TestCase[];
  recipes: ReadonlyMap<string, RecipeResult>;
  attestations: ReadonlyMap<string, Attestation>;
  /** Criteria whose governed code changed after their manual attestation was recorded. */
  outdatedAttestations: ReadonlySet<string>;
  commit: string | null;
  /** When each JUnit report was written, by root-relative path, in milliseconds. */
  reportTimes?: ReadonlyMap<string, number>;
  /** The newest file each criterion's proof depends on. Left out when freshness is not checked. */
  changes?: ReadonlyMap<string, Change>;
  /** How this repository runs specl, for the commands a reason suggests. Defaults to `specl`. */
  command?: string;
}

interface Verdict {
  status: CriterionStatus;
  reason: string;
}

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

/** The verdict for proof recorded at `recordedAt` when a file it depends on changed later. */
function outdated(
  entry: CriterionEntry,
  inputs: VerdictInputs,
  recordedAt: number | undefined,
  advice: string,
): Verdict | undefined {
  const change = inputs.changes?.get(entry.id);
  if (!change || recordedAt === undefined || Number.isNaN(recordedAt) || change.at <= recordedAt) {
    return undefined;
  }
  return { status: 'stale', reason: `${change.file} changed after ${advice}` };
}

/** When the oldest of the reports behind these results was written, if every report is known. */
function oldestReport(tests: readonly TestCase[], inputs: VerdictInputs): number | undefined {
  const times = tests.map((test) => inputs.reportTimes?.get(test.report ?? ''));
  return times.every((time) => time !== undefined) ? Math.min(...times) : undefined;
}

function judgeTests(
  entry: CriterionEntry,
  inputs: VerdictInputs,
  tests: readonly TestCase[],
): Verdict {
  const links = inputs.links.get(entry.id) ?? [];
  if (links.length === 0) {
    const reason =
      tests.length > 0
        ? `A test result names ${entry.id}, but no file matched by the "tests" globs does. Check the globs in the config.`
        : `No test names ${entry.id}. Put the ID in a test name.`;
    return { status: 'unlinked', reason };
  }
  const failed = tests.filter((test) => test.status === 'failed');
  if (failed.length > 0) {
    return {
      status: 'failed',
      reason: `${plural(failed.length, 'test')} failed: ${failed[0]?.name}`,
    };
  }
  const passed = tests.filter((test) => test.status === 'passed');
  if (passed.length > 0) {
    const advice = 'the test report was written. Run the tests again.';
    return (
      outdated(entry, inputs, oldestReport(passed, inputs), advice) ?? {
        status: 'passed',
        reason: `${plural(passed.length, 'test')} passed.`,
      }
    );
  }
  if (tests.length > 0) {
    return { status: 'skipped', reason: 'Every test that names it was skipped.' };
  }
  return links.every((link) => link.pending)
    ? { status: 'skipped', reason: 'Every test that names it is marked todo or skip.' }
    : { status: 'linked', reason: 'A test names it. No test result was supplied.' };
}

function judgeRecipe(entry: CriterionEntry, inputs: VerdictInputs): Verdict {
  const result = inputs.recipes.get(entry.id);
  if (!result) {
    const run = `${inputs.command ?? 'specl'} run ${entry.id}`;
    return { status: 'unverified', reason: `Recipe not run. Run: ${run}` };
  }
  if (result.fingerprint !== entry.fingerprint) {
    return { status: 'stale', reason: 'The criterion changed since its recipe ran.' };
  }
  if (inputs.commit !== null && result.commit !== inputs.commit) {
    return { status: 'stale', reason: 'The recipe ran on a different commit.' };
  }
  const failure = result.steps.find((step) => !step.ok);
  if (failure) {
    return {
      status: 'failed',
      reason: `Step "${failure.name ?? failure.run}" failed: ${failure.failure}`,
    };
  }
  const advice = `the recipe ran. Run: ${inputs.command ?? 'specl'} run ${entry.id}`;
  return (
    outdated(entry, inputs, Date.parse(result.ranAt), advice) ?? {
      status: 'passed',
      reason: `${plural(result.steps.length, 'recipe step')} passed.`,
    }
  );
}

function judgeManual(entry: CriterionEntry, inputs: VerdictInputs): Verdict {
  const attestation = inputs.attestations.get(entry.id);
  if (!attestation) {
    return {
      status: 'unverified',
      reason: `Not attested. A person runs the steps, then: ${inputs.command ?? 'specl'} attest ${entry.id} --pass --by <name>`,
    };
  }
  if (attestation.fingerprint !== entry.fingerprint) {
    return { status: 'stale', reason: 'The criterion changed since it was attested.' };
  }
  if (inputs.outdatedAttestations.has(entry.id)) {
    return { status: 'stale', reason: 'Code in its scope changed since it was attested.' };
  }
  return attestation.status === 'passed'
    ? {
        status: 'passed',
        reason: `Attested by ${attestation.by} on ${attestation.at.slice(0, 10)}.`,
      }
    : { status: 'failed', reason: `Marked failed by ${attestation.by}.` };
}

function judge(entry: CriterionEntry, inputs: VerdictInputs, tests: readonly TestCase[]): Verdict {
  if (entry.criterion.status === 'draft') {
    return { status: 'draft', reason: 'Draft. Not gated until it is made active.' };
  }
  switch (entry.criterion.verify.kind) {
    case 'recipe':
      return judgeRecipe(entry, inputs);
    case 'manual':
      return judgeManual(entry, inputs);
    default:
      return judgeTests(entry, inputs, tests);
  }
}

/** Groups test results by the criterion IDs found in their suite and test names. */
function testsByCriterion(
  tests: readonly TestCase[],
  known: ReadonlySet<string>,
): Map<string, TestCase[]> {
  const grouped = new Map<string, TestCase[]>();
  for (const test of tests) {
    for (const id of findKnownIds(`${test.suite ?? ''} ${test.name}`, known)) {
      grouped.set(id, [...(grouped.get(id) ?? []), test]);
    }
  }
  return grouped;
}

/**
 * The verdict for every criterion that is not deprecated. This function is pure: the same inputs
 * always give the same verdicts, and nothing an agent writes outside those inputs can change them.
 */
export function judgeContract(inputs: VerdictInputs): CriterionResult[] {
  const known = new Set(inputs.contract.criteria.map((entry) => entry.id));
  const grouped = testsByCriterion(inputs.tests, known);
  return inputs.contract.criteria
    .filter((entry) => entry.criterion.status !== 'deprecated')
    .map((entry) => {
      const tests = grouped.get(entry.id) ?? [];
      const recipe = inputs.recipes.get(entry.id);
      const attestation = inputs.attestations.get(entry.id);
      return {
        criterion: entry.id,
        spec: entry.specId,
        title: entry.criterion.title,
        kind: entry.criterion.verify.kind,
        ...judge(entry, inputs, tests),
        fingerprint: entry.fingerprint,
        links: inputs.links.get(entry.id) ?? [],
        tests,
        ...(recipe ? { recipe } : {}),
        ...(attestation ? { attestation } : {}),
      };
    });
}

/** Statuses that fail the gate. Strict mode accepts only proof: `passed`, or `draft`. */
export function failingStatuses(strict: boolean): ReadonlySet<CriterionStatus> {
  return new Set<CriterionStatus>(
    strict
      ? ['failed', 'skipped', 'unlinked', 'linked', 'unverified', 'stale']
      : ['failed', 'skipped', 'unlinked'],
  );
}

export function summarize(results: readonly CriterionResult[]): Record<string, number> {
  const summary: Record<string, number> = {};
  for (const { status } of results) {
    summary[status] = (summary[status] ?? 0) + 1;
  }
  return summary;
}
