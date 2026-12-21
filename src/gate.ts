import { judgeBreaks } from './breaks/judge.ts';
import { compileContract } from './compile/contract.ts';
import { runConfiguredTests } from './evidence/test-run.ts';
import { buildOutputs, staleOutputs } from './compile/output.ts';
import type { Contract } from './compile/types.ts';
import { checkDrift, type DriftOptions } from './drift/check.ts';
import { changedSince, headCommit, isDirty } from './drift/git.ts';
import { readRunInputs, recordFileOf } from './evidence/digest.ts';
import { selectByLabels } from './evidence/labels.ts';
import { currentInputs, inputsOf, latestChanges, modifiedAt } from './evidence/freshness.ts';
import { parseJUnit } from './evidence/junit.ts';
import { weakProofProblems } from './evidence/signals.ts';
import { deferredProofProblems } from './evidence/tier-records.ts';
import { runRecipe } from './evidence/recipes.ts';
import { readAttestations, readRecipeResults, saveRecipeResults } from './evidence/store.ts';
import { failingStatuses, isDeferred, judgeContract, summarize } from './evidence/verdict.ts';
import { findFiles, globMatcher, readFiles } from './fs.ts';
import type { Attestation, Evidence, Link, RecipeResult, TestCase } from './model/evidence.ts';
import { error, hasErrors, warning, type Problem } from './model/problem.ts';
import type { Project } from './project.ts';
import { traceProject } from './trace/scan.ts';
import { VERSION } from './version.ts';
import { workspaceProblems } from './workspace/duplicates.ts';

export interface GateOptions extends DriftOptions {
  /** Require a passing result for every active criterion, not just a link. */
  strict?: boolean;
  /** Extra JUnit XML globs, on top of the ones in the config. */
  junit?: readonly string[];
  /** Run every recipe before judging, instead of reading earlier `specl run` results. */
  runRecipes?: boolean;
  /** Skip the check that the committed generated directory matches the sources. */
  skipGeneratedCheck?: boolean;
  /** Gate this tier and every faster one. Criteria in slower tiers are deferred. */
  tier?: string;
  /** Judge only the criteria with one of these labels. Every project-wide check still runs. */
  labels?: readonly string[];
  /** With `runRecipes`, run every Break, not only those whose inputs changed (ADR-031). */
  allBreaks?: boolean;
}

const warn = (text: string): void => {
  process.stderr.write(`${text}\n`);
};

async function generatedProblems(project: Project, contract: Contract): Promise<Problem[]> {
  const outputs = buildOutputs(contract, project.config.outDir);
  const stale = await staleOutputs(project, outputs);
  return stale.map(({ file, state }) =>
    error('generated-stale', `Generated file is ${state}. Run: ${project.config.command} compile`, {
      file,
    }),
  );
}

interface TestResults {
  tests: TestCase[];
  /** The report files that were read, root-relative. */
  files: string[];
  /** When each report was written, in milliseconds. */
  reportTimes: Map<string, number>;
  /** The inputs `specl record` bound to each report that has a matching record. */
  reportInputs: Map<string, Record<string, string>>;
  problems: Problem[];
}

async function readTestResults(project: Project, extra: readonly string[]): Promise<TestResults> {
  const patterns = [...project.config.junit, ...extra];
  const files = await findFiles(project.root, patterns);
  const reports = await readFiles(project.root, files);
  const problems =
    patterns.length > 0 && files.length === 0
      ? [warning('junit-missing', `No JUnit report matches ${patterns.join(', ')}.`)]
      : [];
  const reportTimes = new Map<string, number>();
  const reportInputs = new Map<string, Record<string, string>>();
  for (const { file, text } of reports) {
    reportTimes.set(file, await modifiedAt(project.root, file));
    const recorded = await readRunInputs(project.root, file, text);
    if (recorded) {
      reportInputs.set(file, recorded);
    }
  }
  const tests = reports.flatMap(({ file, text }) =>
    parseJUnit(text).map((test) => ({ ...test, report: file })),
  );
  return { tests, files, reportTimes, reportInputs, problems };
}

/** JUnit reports and their records: outputs of a test run, never inputs to one. */
const reportGlobs = (patterns: readonly string[]): string[] => [
  ...patterns,
  ...patterns.map(recordFileOf),
];

async function runAllRecipes(
  project: Project,
  contract: Contract,
  links: ReadonlyMap<string, Link[]>,
  {
    commit,
    tier,
    only,
    junit = [],
  }: {
    commit: string | null;
    tier?: string;
    only?: ReadonlySet<string>;
    /** Report globs given to this gate run, besides the config's. */
    junit?: readonly string[];
  },
) {
  const tiers = { tiers: project.config.tiers, gatedTier: tier };
  const recipes = contract.criteria.filter(
    (entry) =>
      entry.criterion.verify.kind === 'recipe' &&
      entry.criterion.status === 'active' &&
      (!only || only.has(entry.id)) &&
      !isDeferred(entry, tiers),
  );
  // The same reports the verdicts leave out, so a recipe is judged on the files it was bound to.
  const exclude = reportGlobs([...project.config.junit, ...junit]);
  const results = [];
  for (const entry of recipes) {
    const result = await runRecipe(entry, project.root, commit);
    results.push({
      ...result,
      inputs: await inputsOf(project, { contract, entry }, links, exclude),
    });
  }
  await saveRecipeResults(project, results);
}

/** Manual attestations whose governed code changed after the commit they were recorded on. */
async function outdatedAttestations(
  project: Project,
  contract: Contract,
  attestations: ReadonlyMap<string, Attestation>,
): Promise<Set<string>> {
  const outdated = new Set<string>();
  const changes = new Map<string, string[]>();
  for (const entry of contract.criteria) {
    const commit = attestations.get(entry.id)?.commit;
    if (!commit) {
      continue;
    }
    const changed = changes.get(commit) ?? (await changedSince(project.root, commit));
    changes.set(commit, changed);
    if (changed.some(globMatcher(entry.scope))) {
      outdated.add(entry.id);
    }
  }
  return outdated;
}

/**
 * What freshness is judged by: file times for every criterion, and content digests when a report
 * or a recipe result carries recorded inputs. Reports and their records never count as inputs.
 */
async function freshnessInputs(
  project: Project,
  contract: Contract,
  links: ReadonlyMap<string, Link[]>,
  {
    junit,
    extraJunit,
    recipes,
  }: {
    junit: TestResults;
    extraJunit: readonly string[];
    recipes: ReadonlyMap<string, RecipeResult>;
  },
) {
  const exclude = reportGlobs([...project.config.junit, ...extraJunit, ...junit.files]);
  const changes = await latestChanges(project, contract, links, exclude);
  const recorded =
    junit.reportInputs.size > 0 || Array.from(recipes.values()).some((result) => result.inputs);
  return recorded
    ? {
        changes,
        inputs: await currentInputs(project, contract, links, exclude),
        notInput: globMatcher(exclude),
      }
    : { changes };
}

const breakOptions = (
  run: boolean,
  options: GateOptions,
  only: ReadonlySet<string> | undefined,
) => ({
  run,
  all: options.allBreaks === true,
  ...(options.base ? { base: options.base } : {}),
  ...(only ? { only } : {}),
  junit: options.junit ?? [],
});

/** Runs the config's tests, then the recipes, and returns the problems of the test run. */
async function runTestsAndRecipes(
  project: Project,
  contract: Contract,
  links: Map<string, Link[]>,
  {
    commit,
    options,
    only,
  }: { commit: string | null; options: GateOptions; only: ReadonlySet<string> | undefined },
): Promise<Problem[]> {
  const problems = await runConfiguredTests(project, warn);
  await runAllRecipes(project, contract, links, {
    commit,
    ...(options.tier ? { tier: options.tier } : {}),
    ...(only ? { only } : {}),
    junit: options.junit ?? [],
  });
  return problems;
}

/** Links, results and verdicts: everything the gate reads about the proof of each criterion. */
async function judgeProof(
  project: Project,
  contract: Contract,
  {
    compiledOk,
    commit,
    options,
    only,
  }: {
    compiledOk: boolean;
    commit: string | null;
    options: GateOptions;
    only: ReadonlySet<string> | undefined;
  },
) {
  const trace = await traceProject(project, contract);
  const run = options.runRecipes === true && compiledOk;
  const testRun = run
    ? await runTestsAndRecipes(project, contract, trace.links, { commit, options, only })
    : [];
  const junit = await readTestResults(project, options.junit ?? []);
  const attested = await readAttestations(project);
  const recipes = await readRecipeResults(project);
  const freshness = project.config.checkFreshness
    ? await freshnessInputs(project, contract, trace.links, {
        junit,
        extraJunit: options.junit ?? [],
        recipes,
      })
    : {};
  const verdicts = judgeContract({
    contract,
    links: trace.links,
    tests: junit.tests,
    recipes,
    attestations: attested.attestations,
    outdatedAttestations: await outdatedAttestations(project, contract, attested.attestations),
    commit,
    reportTimes: junit.reportTimes,
    command: project.config.command,
    tiers: project.config.tiers,
    gatedTier: options.tier,
    reportInputs: junit.reportInputs,
    ...freshness,
  });
  const breaks = await judgeBreaks(project, contract, {
    results: verdicts,
    links: trace.links,
    options: breakOptions(run, options, only),
  });
  const problems = [
    ...testRun,
    ...trace.problems,
    ...junit.problems,
    ...attested.problems,
    ...breaks.problems,
  ];
  return { trace, results: breaks.results, problems };
}

/**
 * Runs every check and returns the evidence record: compile, generated output, trace, test
 * results, recipes, attestations, verdicts and drift. Everything is recomputed from source.
 */
export async function runGate(project: Project, options: GateOptions = {}): Promise<Evidence> {
  const strict = options.strict ?? false;
  const compiled = await compileContract(project);
  const { contract } = compiled;
  const commit = await headCommit(project.root);
  const selection = selectByLabels(contract, options.labels);
  const only = selection.ids;
  const proof = await judgeProof(project, contract, {
    compiledOk: compiled.ok,
    commit,
    options,
    only,
  });
  const { trace } = proof;
  const results = only
    ? proof.results.filter((result) => only.has(result.criterion))
    : proof.results;
  const drifted = await checkDrift(project, contract, trace.links, options);
  const stale =
    options.skipGeneratedCheck || !compiled.ok ? [] : await generatedProblems(project, contract);
  const problems = [
    ...compiled.problems,
    // A spec that does not compile carries no labels, so its labels would read as unknown and the
    // refusal would hide the compile errors that fail the gate anyway.
    ...(compiled.ok ? selection.problems : []),
    ...(await workspaceProblems(project, contract)),
    ...stale,
    ...proof.problems,
    ...(await weakProofProblems(project, contract, trace.links)),
    ...(await deferredProofProblems(project, contract, results)),
    ...drifted.problems,
  ];
  const failing = failingStatuses(strict);
  const ok =
    !hasErrors(problems) &&
    !results.some((result) => failing.has(result.status)) &&
    !drifted.drift.some((finding) => finding.severity === 'error');
  return {
    evidenceVersion: 1,
    tool: { name: 'specl', version: VERSION },
    commit,
    dirty: await isDirty(project.root),
    createdAt: new Date().toISOString(),
    strict,
    ...(options.labels && options.labels.length > 0 ? { labels: [...options.labels] } : {}),
    ok,
    summary: summarize(results),
    results,
    problems,
    drift: drifted.drift,
  };
}
