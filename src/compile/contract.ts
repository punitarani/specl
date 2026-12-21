import { existsSync } from 'node:fs';
import path from 'node:path';
import { findFiles } from '../fs.ts';
import { error, hasErrors, warning, type Problem } from '../model/problem.ts';
import type { Criterion, Spec } from '../model/spec.ts';
import { resolveCaseSets, type CaseSet } from './case-sets.ts';
import type { Project } from '../project.ts';
import { loadDocs } from './docs.ts';
import { fingerprintOf } from './fingerprint.ts';
import { loadSpec } from './load.ts';
import type { CompileResult, Contract, CriterionEntry } from './types.ts';
import { structureProblems } from '../ready.ts';
import { validateContract } from './validate.ts';

/** The cases a criterion requires: its own list, or the cases of the set it names. */
function casesOf(verify: Criterion['verify'], sets: ReadonlyMap<string, CaseSet>) {
  if ('cases' in verify && verify.cases) {
    return verify.cases;
  }
  return 'caseSet' in verify && verify.caseSet ? sets.get(verify.caseSet)?.cases : undefined;
}

function entriesOf(spec: Spec, sets: ReadonlyMap<string, CaseSet>): CriterionEntry[] {
  return spec.criteria.map((criterion) => {
    const cases = casesOf(criterion.verify, sets);
    return {
      id: criterion.id,
      specId: spec.id,
      source: spec.source ?? '',
      criterion,
      scope: criterion.scope ?? spec.scope,
      fingerprint: fingerprintOf(criterion),
      labels: Array.from(new Set([...(spec.labels ?? []), ...(criterion.labels ?? [])])).toSorted(),
      ...(cases ? { cases } : {}),
    };
  });
}

/** Criteria that name a case set the config does not declare. */
function unknownCaseSets(project: Project, contract: Contract): Problem[] {
  return contract.criteria.flatMap((entry) => {
    const { verify } = entry.criterion;
    const name = 'caseSet' in verify ? verify.caseSet : undefined;
    // Own keys only: `in` would find `constructor` on every object.
    if (name === undefined || Object.hasOwn(project.config.caseSets, name)) {
      return [];
    }
    const known = Object.keys(project.config.caseSets).join(', ') || 'none';
    const message = `${entry.id} names case set "${name}", which the config does not declare (${known}).`;
    return [error('case-set-unknown', message, { file: entry.source, criterion: entry.id })];
  });
}

/** A project without a single spec is a mistake, usually a wrong directory or a wrong glob. */
function noSpecs({ root, config }: Project): Problem {
  return error(
    'no-specs',
    `No spec files match ${config.specs.join(', ')} in ${root}. Run specl from the directory that holds the specs, or run: specl init`,
  );
}

/** Criteria whose tier the config does not list. Such a criterion would be deferred forever. */
function unknownTiers(project: Project, contract: Contract): Problem[] {
  const known = new Set(project.config.tiers);
  return contract.criteria.flatMap((entry) => {
    const { verify } = entry.criterion;
    const tier = 'tier' in verify ? verify.tier : undefined;
    if (tier === undefined || known.has(tier)) {
      return [];
    }
    const listed = project.config.tiers.join(', ') || 'none';
    return [
      error(
        'tier-unknown',
        `${entry.id} names tier "${tier}", which the config does not list (${listed}).`,
        {
          file: entry.source,
          criterion: entry.id,
        },
      ),
    ];
  });
}

/**
 * Active criteria whose scope matches no file. Such a scope governs nothing, so drift never sees
 * the code it was meant to watch.
 */
async function unmatchedScopes(project: Project, contract: Contract): Promise<Problem[]> {
  const { root, config } = project;
  const ignore = [...config.ignore, ...config.specs, `${config.outDir}/**`];
  const matches = new Map<string, Promise<boolean>>();
  const problems: Problem[] = [];
  for (const entry of contract.criteria) {
    const key = JSON.stringify(entry.scope);
    if (entry.criterion.status !== 'active' || entry.scope.length === 0) {
      continue;
    }
    const found =
      matches.get(key) ?? findFiles(root, entry.scope, ignore).then((files) => files.length > 0);
    matches.set(key, found);
    if (!(await found)) {
      const globs = entry.scope.join(', ');
      problems.push(
        warning('scope-unmatched', `The scope of ${entry.id} (${globs}) matches no file.`, {
          file: entry.source,
          criterion: entry.id,
        }),
      );
    }
  }
  return problems;
}

/**
 * Builds the contract from the spec sources. This always starts from source and never reads the
 * generated directory, so a stale or edited copy on a branch cannot change what the gate sees.
 */
export async function compileContract(project: Project): Promise<CompileResult> {
  const { root, config } = project;
  const files = await findFiles(root, config.specs, [...config.ignore, `${config.outDir}/**`]);
  const loaded = await Promise.all(files.map((file) => loadSpec(project, file)));
  const specs = loaded.flatMap(({ spec }) => (spec ? [spec] : []));
  const docs = await loadDocs(project);
  const caseSets = await resolveCaseSets(project);
  const contract: Contract = {
    specs,
    criteria: specs.flatMap((spec) => entriesOf(spec, caseSets.sets)),
    docs: docs.files,
    docStatus: docs.statuses,
    caseSets: caseSets.sets,
  };
  const problems = [
    ...(files.length === 0 ? [noSpecs(project)] : []),
    ...loaded.flatMap((result) => result.problems),
    ...validateContract(contract, (file) => existsSync(path.join(root, file))),
    ...(await unmatchedScopes(project, contract)),
    ...unknownTiers(project, contract),
    ...caseSets.problems,
    ...unknownCaseSets(project, contract),
    ...contract.specs.flatMap((spec) =>
      structureProblems(
        spec,
        contract.criteria.filter((entry) => entry.specId === spec.id),
      ),
    ),
  ];
  return { contract, problems, ok: !hasErrors(problems) };
}
