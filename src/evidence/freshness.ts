import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { Contract } from '../compile/types.ts';
import { ignoredByGit } from '../drift/git.ts';
import { findFiles } from '../fs.ts';
import type { Link } from '../model/evidence.ts';
import type { Project } from '../project.ts';
import { digestFile } from './digest.ts';

/** The most recently modified file that a criterion's proof depends on. */
export interface Change {
  file: string;
  /** When it was last modified, in whole milliseconds since the epoch. */
  at: number;
}

/** When a file was last modified, in whole milliseconds. 0 when it does not exist. */
export async function modifiedAt(root: string, file: string): Promise<number> {
  try {
    return Math.floor((await stat(path.join(root, file))).mtimeMs);
  } catch {
    return 0;
  }
}

/** Loads the value for `key` once and hands the same promise to every later caller. */
function remember<Value>(
  cache: Map<string, Promise<Value>>,
  key: string,
  load: () => Promise<Value>,
): Promise<Value> {
  const loading = cache.get(key) ?? load();
  cache.set(key, loading);
  return loading;
}

/**
 * Looks up modification times and scope contents once each, however many criteria share them.
 * Files that git ignores are left out of a scope: a cache or a build output is not code.
 */
async function fileReader(project: Project, exclude: readonly string[]) {
  const { root, config } = project;
  const ignore = [
    ...config.ignore,
    ...config.specs,
    ...exclude,
    `${config.outDir}/**`,
    `${config.evidenceDir}/**`,
    `${config.attestationsDir}/**`,
  ];
  const ignored = await ignoredByGit(root);
  const times = new Map<string, Promise<number>>();
  const scopes = new Map<string, Promise<string[]>>();
  const tracked = async (globs: readonly string[]): Promise<string[]> =>
    (await findFiles(root, globs, ignore)).filter((file) => !ignored(file));
  const digests = new Map<string, Promise<string | undefined>>();
  return {
    digest: (file: string) => remember(digests, file, () => digestFile(root, file)),
    time: (file: string) => remember(times, file, () => modifiedAt(root, file)),
    scope: (globs: readonly string[]) =>
      remember(scopes, JSON.stringify(globs), () => tracked(globs)),
  };
}

/**
 * For each active criterion, the newest file among the code in its scope and the test files that
 * name it. Files that git ignores do not count as code. A test or recipe result recorded before that moment says nothing about the current code,
 * so the gate reports it as stale. `exclude` lists files that never count, such as the reports.
 */
export async function latestChanges(
  project: Project,
  contract: Contract,
  links: ReadonlyMap<string, Link[]>,
  exclude: readonly string[] = [],
): Promise<Map<string, Change>> {
  const reader = await fileReader(project, exclude);
  const changes = new Map<string, Change>();
  for (const entry of contract.criteria) {
    if (entry.criterion.status !== 'active') {
      continue;
    }
    const tests = (links.get(entry.id) ?? []).map((link) => link.file);
    const files = new Set([...(await reader.scope(entry.scope)), ...tests]);
    let newest: Change | undefined;
    for (const file of files) {
      const at = await reader.time(file);
      if (at > (newest?.at ?? 0)) {
        newest = { file, at };
      }
    }
    if (newest) {
      changes.set(entry.id, newest);
    }
  }
  return changes;
}

/**
 * For each active criterion, the digest of every file its proof depends on: the code in its scope
 * and the test files that name it. A result is fresh when these match what was recorded with it.
 */
export async function currentInputs(
  project: Project,
  contract: Contract,
  links: ReadonlyMap<string, Link[]>,
  exclude: readonly string[] = [],
): Promise<Map<string, Map<string, string>>> {
  const reader = await fileReader(project, exclude);
  const inputs = new Map<string, Map<string, string>>();
  for (const entry of contract.criteria) {
    if (entry.criterion.status !== 'active') {
      continue;
    }
    const tests = (links.get(entry.id) ?? []).map((link) => link.file);
    const files = new Map<string, string>();
    for (const file of new Set([...(await reader.scope(entry.scope)), ...tests])) {
      const digest = await reader.digest(file);
      if (digest !== undefined) {
        files.set(file, digest);
      }
    }
    inputs.set(entry.id, files);
  }
  return inputs;
}

/**
 * The digest of every file one criterion's proof depends on, read now. Read right after its
 * recipe runs, so what an earlier recipe changed, and what this one wrote in its own scope, such as
 * a build output, counts as what it ran on, as the run time did before results carried digests.
 */
export async function inputsOf(
  project: Project,
  { contract, entry }: { contract: Contract; entry: Contract['criteria'][number] },
  links: ReadonlyMap<string, Link[]>,
  exclude: readonly string[] = [],
): Promise<Record<string, string>> {
  const inputs = await currentInputs(project, { ...contract, criteria: [entry] }, links, exclude);
  return Object.fromEntries(inputs.get(entry.id) ?? []);
}
