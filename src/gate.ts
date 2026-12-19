import { compileContract } from './compile/contract.ts';
import { buildOutputs, staleOutputs } from './compile/output.ts';
import type { Contract } from './compile/types.ts';
import { checkDrift, type DriftOptions } from './drift/check.ts';
import { changedSince, headCommit, isDirty } from './drift/git.ts';
import { latestChanges, modifiedAt } from './evidence/freshness.ts';
import { parseJUnit } from './evidence/junit.ts';
import { weakProofProblems } from './evidence/signals.ts';
import { runRecipe } from './evidence/recipes.ts';
import { readAttestations, readRecipeResults, saveRecipeResults } from './evidence/store.ts';
import { failingStatuses, isDeferred, judgeContract, summarize } from './evidence/verdict.ts';
import { findFiles, globMatcher, readFiles } from './fs.ts';
import type { Attestation, Evidence, TestCase } from './model/evidence.ts';
import { error, hasErrors, warning, type Problem } from './model/problem.ts';
import type { Project } from './project.ts';
import { traceProject } from './trace/scan.ts';
import { VERSION } from './version.ts';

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
}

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
  for (const file of files) {
    reportTimes.set(file, await modifiedAt(project.root, file));
  }
  const tests = reports.flatMap(({ file, text }) =>
    parseJUnit(text).map((test) => ({ ...test, report: file })),
  );
  return { tests, files, reportTimes, problems };
}

async function runAllRecipes(
  project: Project,
  contract: Contract,
  commit: string | null,
  tier: string | undefined,
) {
  const tiers = { tiers: project.config.tiers, gatedTier: tier };
  const recipes = contract.criteria.filter(
    (entry) =>
      entry.criterion.verify.kind === 'recipe' &&
      entry.criterion.status === 'active' &&
      !isDeferred(entry, tiers),
  );
  const results = [];
  for (const entry of recipes) {
    results.push(await runRecipe(entry, project.root, commit));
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
 * Runs every check and returns the evidence record: compile, generated output, trace, test
 * results, recipes, attestations, verdicts and drift. Everything is recomputed from source.
 */
export async function runGate(project: Project, options: GateOptions = {}): Promise<Evidence> {
  const strict = options.strict ?? false;
  const compiled = await compileContract(project);
  const { contract } = compiled;
  const commit = await headCommit(project.root);
  if (options.runRecipes && compiled.ok) {
    await runAllRecipes(project, contract, commit, options.tier);
  }
  const trace = await traceProject(project, contract);
  const junit = await readTestResults(project, options.junit ?? []);
  const attested = await readAttestations(project);
  const changes = project.config.checkFreshness
    ? await latestChanges(project, contract, trace.links, junit.files)
    : undefined;
  const results = judgeContract({
    contract,
    links: trace.links,
    tests: junit.tests,
    recipes: await readRecipeResults(project),
    attestations: attested.attestations,
    outdatedAttestations: await outdatedAttestations(project, contract, attested.attestations),
    commit,
    reportTimes: junit.reportTimes,
    command: project.config.command,
    tiers: project.config.tiers,
    gatedTier: options.tier,
    ...(changes ? { changes } : {}),
  });
  const drifted = await checkDrift(project, contract, trace.links, options);
  const stale =
    options.skipGeneratedCheck || !compiled.ok ? [] : await generatedProblems(project, contract);
  const problems = [
    ...compiled.problems,
    ...stale,
    ...trace.problems,
    ...(await weakProofProblems(project, contract, trace.links)),
    ...junit.problems,
    ...attested.problems,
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
    ok,
    summary: summarize(results),
    results,
    problems,
    drift: drifted.drift,
  };
}
