import type { ContractIndex } from '../compile/render-index.ts';
import type { Contract } from '../compile/types.ts';
import type { DriftFinding, Link } from '../model/evidence.ts';
import { warning, type Problem } from '../model/problem.ts';
import type { Project } from '../project.ts';
import { findTestFiles } from '../trace/scan.ts';
import { findDrift } from './drift.ts';
import { changedSince, fileAt, headCommit, resolveBase } from './git.ts';

export interface DriftOptions {
  /** Git ref to compare against. Defaults to the config, then to the main branch. */
  base?: string;
  /** Do not report spec sources that changed together with the code they govern. */
  allowSpecChange?: boolean;
}

export interface DriftCheck {
  drift: DriftFinding[];
  problems: Problem[];
}

async function indexAt(project: Project, commit: string): Promise<ContractIndex | undefined> {
  const text = await fileAt(project.root, commit, `${project.config.outDir}/index.json`);
  try {
    return text === undefined ? undefined : (JSON.parse(text) as ContractIndex);
  } catch {
    return undefined;
  }
}

/** The changed spec sources that already existed at `commit`. */
async function sourcesAt(
  project: Project,
  contract: Contract,
  commit: string,
  changed: readonly string[],
): Promise<Set<string>> {
  const existing = new Set<string>();
  for (const { source } of contract.specs) {
    if (source && changed.includes(source) && (await fileAt(project.root, commit, source))) {
      existing.add(source);
    }
  }
  return existing;
}

/** `--allow-spec-change` turns a rule off for the whole run, so every run that uses it says so. */
const waiverUsed = () =>
  warning(
    'waiver-used',
    '--allow-spec-change turned off the spec-with-code rule for this run. It is deprecated and goes away in 1.0: write a new changeReason on the criterion instead.',
  );

/** Compares the working tree with the base commit and applies the drift rules. */
export async function checkDrift(
  project: Project,
  contract: Contract,
  links: ReadonlyMap<string, Link[]>,
  options: DriftOptions = {},
): Promise<DriftCheck> {
  const { root, config } = project;
  const base = await resolveBase(root, options.base ?? config.drift.base);
  if (!base) {
    const note = warning(
      'drift-skipped',
      'No base commit found, so drift was not checked. Pass --base <ref>.',
    );
    return { drift: [], problems: (await headCommit(root)) ? [note] : [] };
  }
  const testFiles = new Set(await findTestFiles(project));
  const changed = await changedSince(root, base);
  const baseIndex = await indexAt(project, base);
  const drift = findDrift({
    contract,
    baseIndex,
    baseSources: baseIndex ? new Set() : await sourcesAt(project, contract, base, changed),
    changed,
    links,
    isTestFile: (file) => testFiles.has(file),
    rules: options.allowSpecChange ? { ...config.drift, specWithCode: 'off' } : config.drift,
  });
  return { drift, problems: options.allowSpecChange ? [waiverUsed()] : [] };
}
