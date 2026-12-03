import { existsSync } from 'node:fs';
import path from 'node:path';
import { findFiles } from '../fs.ts';
import { error, hasErrors, type Problem } from '../model/problem.ts';
import type { Spec } from '../model/spec.ts';
import type { Project } from '../project.ts';
import { loadDocIds } from './docs.ts';
import { fingerprintOf } from './fingerprint.ts';
import { loadSpec } from './load.ts';
import type { CompileResult, Contract, CriterionEntry } from './types.ts';
import { validateContract } from './validate.ts';

function entriesOf(spec: Spec): CriterionEntry[] {
  return spec.criteria.map((criterion) => ({
    id: criterion.id,
    specId: spec.id,
    source: spec.source ?? '',
    criterion,
    scope: criterion.scope ?? spec.scope,
    fingerprint: fingerprintOf(criterion),
  }));
}

/** A project without a single spec is a mistake, usually a wrong directory or a wrong glob. */
function noSpecs({ root, config }: Project): Problem {
  return error(
    'no-specs',
    `No spec files match ${config.specs.join(', ')} in ${root}. Run specl from the directory that holds the specs, or run: specl init`,
  );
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
  const contract: Contract = {
    specs,
    criteria: specs.flatMap(entriesOf),
    docs: await loadDocIds(project),
  };
  const problems = [
    ...(files.length === 0 ? [noSpecs(project)] : []),
    ...loaded.flatMap((result) => result.problems),
    ...validateContract(contract, (file) => existsSync(path.join(root, file))),
  ];
  return { contract, problems, ok: !hasErrors(problems) };
}
