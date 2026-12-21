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
import { changedSinceRecorded } from './digest.ts';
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
  /**
   * The inputs `specl record` bound to each JUnit report, by root-relative report path. A result
   * from such a report is fresh when its criterion's files still have these digests.
   */
  reportInputs?: ReadonlyMap<string, Readonly<Record<string, string>>>;
  /**
   * The current digest of every file each criterion's proof depends on. Left out when freshness is
   * not checked, or when no result carries recorded inputs.
   */
  inputs?: ReadonlyMap<string, ReadonlyMap<string, string>>;
  /**
   * Files that never count as inputs, such as the reports this gate read. A recorded file among
   * them is left out of `inputs` without being removed, so it never makes a result stale.
   */
  notInput?: (file: string) => boolean;
  /** How this repository runs specl, for the commands a reason suggests. Defaults to `specl`. */
  command?: string;
  /** The slower tiers from the config, fastest first. */
  tiers?: readonly string[];
  /** The tier being gated. Criteria in a slower tier are deferred. Left out: no tier is gated. */
  gatedTier?: string;
}

interface Verdict {
  status: CriterionStatus;
  reason: string;
  cases?: CaseResult[];
}

type CaseResult = NonNullable<CriterionResult['cases']>[number];

const escapeRegExp = (text: string): string => text.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A case name as a separate word, in any case: `sqlite` in `test_x[sqlite]` or `TestX/sqlite`. The
 * criterion ID is taken out first, so a case such as `web` is not covered by the ID `WEB-001`.
 */
function namesCase(test: TestCase, name: string, id: string): boolean {
  const ownId = new RegExp(id.split('-').map(escapeRegExp).join('[-_]'), 'gi');
  const text = `${test.suite ?? ''} ${test.name}`.replace(ownId, ' ');
  return new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(name)}(?![A-Za-z0-9])`, 'i').test(text);
}

function judgeCase(name: string, id: string, tests: readonly TestCase[]): CaseResult {
  const statuses = new Set(tests.filter((test) => namesCase(test, name, id)).map((t) => t.status));
  const status = (['failed', 'passed', 'skipped'] as const).find((s) => statuses.has(s));
  return { case: name, status: status ?? 'missing' };
}

const CASE_VERDICT = { failed: 'failed', missing: 'linked', skipped: 'skipped' } as const;

/** Every listed case needs a passing result of its own. Undefined when no case is listed. */
function judgeCases(entry: CriterionEntry, tests: readonly TestCase[]): Verdict | undefined {
  const names = entry.cases;
  if (!names) {
    return undefined;
  }
  const cases = names.map((name) => judgeCase(name, entry.id, tests));
  // A skipped case fails the gate even without --strict, so it outranks a missing one.
  for (const outcome of ['failed', 'skipped', 'missing'] as const) {
    const open = cases.filter((result) => result.status === outcome).map((result) => result.case);
    if (open.length > 0) {
      const reason = `${plural(open.length, 'case')} ${outcome === 'missing' ? 'with no result' : outcome}: ${open.join(', ')}`;
      return { status: CASE_VERDICT[outcome], reason, cases };
    }
  }
  return { status: 'passed', reason: `${plural(cases.length, 'case')} passed.`, cases };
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

/**
 * Whether passing results still hold for the current files. A result from a report that `specl
 * record` bound to its inputs is judged by content; any other by the time its report was written.
 */
function testFreshness(
  entry: CriterionEntry,
  inputs: VerdictInputs,
  passed: readonly TestCase[],
): Verdict | undefined {
  const recordOf = (test: TestCase) => inputs.reportInputs?.get(test.report ?? '');
  const records = Array.from(
    new Set(passed.map(recordOf).filter((record) => record !== undefined)),
  );
  const file = changedSinceRecorded(
    inputs.inputs?.get(entry.id),
    entry.scope,
    records,
    inputs.notInput,
  );
  if (file !== undefined) {
    return { status: 'stale', reason: `${file} changed after the tests ran. Run the tests again.` };
  }
  const unrecorded = passed.filter((test) => recordOf(test) === undefined);
  const advice = 'the test report was written. Run the tests again.';
  return unrecorded.length === 0
    ? undefined
    : outdated(entry, inputs, oldestReport(unrecorded, inputs), advice);
}

/** When the oldest of the reports behind these results was written, if every report is known. */
function oldestReport(tests: readonly TestCase[], inputs: VerdictInputs): number | undefined {
  const times = tests.map((test) => inputs.reportTimes?.get(test.report ?? ''));
  return times.every((time) => time !== undefined) ? Math.min(...times) : undefined;
}

function unlinked(entry: CriterionEntry, tests: readonly TestCase[]): Verdict {
  const reason =
    tests.length > 0
      ? `A test result names ${entry.id}, but no file matched by the "tests" globs does. Check the globs in the config.`
      : `No test names ${entry.id}. Put the ID in a test name.`;
  return { status: 'unlinked', reason };
}

/** The verdict when no linked test passed or failed: skipped, pending, or no result at all. */
function unproven(links: readonly Link[], tests: readonly TestCase[]): Verdict {
  if (tests.length > 0) {
    return { status: 'skipped', reason: 'Every test that names it was skipped.' };
  }
  return links.every((link) => link.pending)
    ? { status: 'skipped', reason: 'Every test that names it is marked todo or skip.' }
    : { status: 'linked', reason: 'A test names it. No test result was supplied.' };
}

function judgeTests(
  entry: CriterionEntry,
  inputs: VerdictInputs,
  tests: readonly TestCase[],
): Verdict {
  const links = inputs.links.get(entry.id) ?? [];
  if (links.length === 0) {
    return unlinked(entry, tests);
  }
  const failed = tests.filter((test) => test.status === 'failed');
  if (failed.length > 0) {
    return {
      status: 'failed',
      reason: `${plural(failed.length, 'test')} failed: ${failed[0]?.name}`,
    };
  }
  const byCase = judgeCases(entry, tests);
  const passed = tests.filter((test) => test.status === 'passed');
  if (passed.length === 0) {
    // Listing cases never makes skipped or todo tests count for more than they do without cases.
    return { ...unproven(links, tests), ...(byCase ? { cases: byCase.cases } : {}) };
  }
  if (byCase && byCase.status !== 'passed') {
    return byCase;
  }
  return (
    testFreshness(entry, inputs, passed) ??
    byCase ?? { status: 'passed', reason: `${plural(passed.length, 'test')} passed.` }
  );
}

/** A recipe result with recorded inputs is judged by content, an older one by when it ran. */
function recipeFreshness(
  entry: CriterionEntry,
  inputs: VerdictInputs,
  result: RecipeResult,
): Verdict | undefined {
  const advice = `the recipe ran. Run: ${inputs.command ?? 'specl'} run ${entry.id}`;
  const current = inputs.inputs?.get(entry.id);
  if (!result.inputs || !current) {
    return outdated(entry, inputs, Date.parse(result.ranAt), advice);
  }
  const changed = changedSinceRecorded(current, entry.scope, [result.inputs], inputs.notInput);
  return changed === undefined
    ? undefined
    : { status: 'stale', reason: `${changed} changed after ${advice}` };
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
  return (
    recipeFreshness(entry, inputs, result) ?? {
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

/** The tier that proves a criterion, when it has one. */
function tierOf(entry: CriterionEntry): string | undefined {
  const { verify } = entry.criterion;
  return 'tier' in verify ? verify.tier : undefined;
}

/** Whether a criterion is proven in a slower tier than the one being gated. */
export function isDeferred(
  entry: CriterionEntry,
  inputs: Pick<VerdictInputs, 'tiers' | 'gatedTier'>,
): boolean {
  const tier = tierOf(entry);
  if (tier === undefined) {
    return false;
  }
  const order = inputs.tiers ?? [];
  return inputs.gatedTier === undefined || order.indexOf(tier) > order.indexOf(inputs.gatedTier);
}

function judge(entry: CriterionEntry, inputs: VerdictInputs, tests: readonly TestCase[]): Verdict {
  if (entry.criterion.status === 'draft') {
    return { status: 'draft', reason: 'Draft. Not gated until it is made active.' };
  }
  if (isDeferred(entry, inputs)) {
    const tier = tierOf(entry);
    return {
      status: 'deferred',
      reason: `Proven in the ${tier} tier. Gated by: gate --tier ${tier}`,
    };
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
      const tier = tierOf(entry);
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
        ...(tier ? { tier } : {}),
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
