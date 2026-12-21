import type { Contract } from '../compile/types.ts';
import { changedSince, resolveBase } from '../drift/git.ts';
import type { CriterionResult, Link } from '../model/evidence.ts';
import type { Problem } from '../model/problem.ts';
import type { Project } from '../project.ts';
import {
  breakInputs,
  breakName,
  breaksOf,
  staleBreakProblems,
  type PlacedBreak,
} from './inputs.ts';
import { readBreakResults, runBreaks, type BreakResult } from './run.ts';

/** How the gate treats Breaks: run the ones that need it, run all of them, or only read results. */
export interface BreakOptions {
  run: boolean;
  all: boolean;
  /** The drift base, from `--base` or the config. */
  base?: string;
  /** With `--label`, only the Breaks of these rules are checked and run, as with recipes. */
  only?: ReadonlySet<string>;
  /** The gate's `--junit` globs, read and restored with the config's around each Break run. */
  junit?: readonly string[];
}

const sameInputs = (a: Readonly<Record<string, string>>, b: Readonly<Record<string, string>>) => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
};

/** Files changed since the drift base, or `undefined` when there is no base to compare with. */
async function changedFiles(project: Project, base: string | undefined) {
  const commit = await resolveBase(project.root, base ?? project.config.drift.base);
  return commit ? new Set(await changedSince(project.root, commit)) : undefined;
}

/** What is known about one Break on the current content. */
type Known = BreakResult | 'kept' | 'unchecked';

/**
 * A Break's result on the current content: the stored one when its inputs match, `kept` when none
 * of its inputs changed since the base, and otherwise one from running it, when the gate runs.
 */
async function knownResults(
  project: Project,
  placed: readonly PlacedBreak[],
  links: ReadonlyMap<string, Link[]>,
  options: BreakOptions,
): Promise<Map<string, Known>> {
  const stored = await readBreakResults(project);
  const changed = await changedFiles(project, options.base);
  const known = new Map<string, Known>();
  const toRun: PlacedBreak[] = [];
  for (const item of placed) {
    const inputs = await breakInputs(project, item, links);
    const result = stored.get(item.key);
    const unchanged =
      changed !== undefined && Object.keys(inputs).every((file) => !changed.has(file));
    if (
      options.run &&
      (options.all || (!unchanged && !(result && sameInputs(result.inputs, inputs))))
    ) {
      toRun.push(item);
    } else if (result && sameInputs(result.inputs, inputs)) {
      known.set(item.key, result);
    } else {
      known.set(item.key, unchanged ? 'kept' : 'unchecked');
    }
  }
  for (const result of await runBreaks(project, toRun, links, options.junit)) {
    known.set(result.key, result);
  }
  return known;
}

/** The verdict a rule's Breaks give a passing result: failed, unverified, or no change. */
function breakVerdict(
  items: readonly PlacedBreak[],
  known: ReadonlyMap<string, Known>,
  { command, hasTest }: { command: string; hasTest: boolean },
): Pick<CriterionResult, 'status' | 'reason'> | undefined {
  for (const item of items) {
    const result = known.get(item.key);
    if (typeof result === 'object' && result.outcome !== 'caught') {
      const what = result.outcome === 'crashed' ? 'crashed the tests' : 'was not caught';
      return { status: 'failed', reason: `${breakName(item)} ${what}. ${result.detail}` };
    }
  }
  const unchecked = items.find((item) => (known.get(item.key) ?? 'unchecked') === 'unchecked');
  if (!unchecked) {
    return undefined;
  }
  const how = hasTest
    ? `Run: ${command} gate --run`
    : 'Set `test` in the config to the command that runs the tests, then run gate --run.';
  return {
    status: 'unverified',
    reason: `${breakName(unchecked)} was not run on this content. ${how}`,
  };
}

/**
 * Checks the Breaks of every passing rule (ADR-031) and folds them into its verdict. A Break that
 * cannot be planted is a `break-stale` error; one that is missed or crashes fails its rule.
 */
export async function judgeBreaks(
  project: Project,
  contract: Contract,
  {
    results,
    links,
    options,
  }: {
    results: readonly CriterionResult[];
    links: ReadonlyMap<string, Link[]>;
    options: BreakOptions;
  },
): Promise<{ results: CriterionResult[]; problems: Problem[] }> {
  const { only } = options;
  const placed = breaksOf(contract.criteria).filter((item) => !only || only.has(item.entry.id));
  const problems = await staleBreakProblems(project, placed);
  const stale = new Set(problems.map((problem) => problem.criterion));
  const passing = new Set(results.filter((r) => r.status === 'passed').map((r) => r.criterion));
  const runnable = placed.filter((item) => passing.has(item.entry.id) && !stale.has(item.entry.id));
  if (runnable.length === 0) {
    return { results: [...results], problems };
  }
  const known = await knownResults(project, runnable, links, options);
  const judged = results.map((result) => {
    const items = runnable.filter((item) => item.entry.id === result.criterion);
    const verdict = breakVerdict(items, known, {
      command: project.config.command,
      hasTest: project.config.test !== undefined,
    });
    return verdict
      ? { ...result, ...verdict, ...(result.state ? { state: 'unproven' as const } : {}) }
      : result;
  });
  return { results: judged, problems };
}
