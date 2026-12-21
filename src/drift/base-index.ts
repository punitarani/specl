import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { compileContract } from '../compile/contract.ts';
import { buildIndex, type ContractIndex } from '../compile/render-index.ts';
import { loadProject, type Project } from '../project.ts';
import { fileAt, repositoryPlace } from './git.ts';

const run = promisify(execFile);

const exists = (target: string): Promise<boolean> =>
  stat(target).then(
    () => true,
    () => false,
  );

/** The committed index at `commit`, for a project that keeps its generated directory. */
async function committedIndex(project: Project, commit: string) {
  const text = await fileAt(project.root, commit, `${project.config.outDir}/index.json`);
  try {
    return text === undefined ? undefined : (JSON.parse(text) as ContractIndex);
  } catch {
    return undefined;
  }
}

/**
 * Writes the project's tree at `commit` into the new directory `dir`, every file as git stores it.
 * `git archive` would honor `export-ignore` and `export-subst`, so a repository that keeps its
 * specs out of release archives would have no specs at the base. A private index is read from the
 * project's tree and checked out from the top of the repository, where `--all` takes every entry;
 * the repository's own index is never touched.
 */
async function extract(project: Project, commit: string, dir: string): Promise<void> {
  const target = path.resolve(dir);
  await mkdir(target, { recursive: true });
  const { top, prefix } = await repositoryPlace(project.root);
  const env = { ...process.env, GIT_INDEX_FILE: `${target}.index` };
  try {
    await run('git', ['read-tree', `${commit}:${prefix}`], { cwd: top, env });
    await run('git', ['checkout-index', '--all', '--force', `--prefix=${target}${path.sep}`], {
      cwd: top,
      env,
    });
  } finally {
    await rm(env.GIT_INDEX_FILE, { force: true });
  }
}

/**
 * Where the tree of `commit` is kept between runs: under `node_modules`, so a TypeScript spec there
 * still resolves its imports and no glob of the project reads the copy. The name holds the
 * project's directory too, so two projects of one repository never share a copy. `undefined` when
 * the project has no `node_modules`.
 */
async function cacheDir(project: Project, commit: string): Promise<string | undefined> {
  const modules = path.join(project.root, 'node_modules');
  if (!(await exists(modules))) {
    return undefined;
  }
  const where = createHash('sha256').update(path.resolve(project.root)).digest('hex').slice(0, 12);
  return path.join(modules, '.cache', 'specl', 'base', `${commit}-${where}`);
}

/** Unpacks the project's tree at `commit` into `dir` once; later calls reuse it. */
async function cached(project: Project, commit: string, dir: string): Promise<string> {
  const done = path.join(dir, '.specl-unpacked');
  if (await exists(done)) {
    return dir;
  }
  await rm(dir, { recursive: true, force: true });
  await extract(project, commit, dir);
  await mkdir(done);
  return dir;
}

/** The index compiled from the specs of the tree at `dir`, with the project's config. */
async function compiledIn(project: Project, dir: string) {
  const base = await loadProject(dir, project.configFile);
  const compiled = await compileContract(base);
  return compiled.ok ? buildIndex(compiled.contract) : undefined;
}

/**
 * The index compiled from the tree at `commit`: from the cached copy under `node_modules`, or,
 * without one, from a private directory of this run, made by `mkdtemp` and removed after. A shared
 * path under the system temp directory would let another user plant the specs and config it runs.
 */
async function compiledAt(project: Project, commit: string) {
  const dir = await cacheDir(project, commit);
  if (dir) {
    return compiledIn(project, await cached(project, commit, dir));
  }
  const scratch = await mkdtemp(path.join(tmpdir(), 'specl-base-'));
  try {
    const tree = path.join(scratch, 'tree');
    await extract(project, commit, tree);
    return await compiledIn(project, tree);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

/**
 * The contract index at `commit`: the committed one when the project keeps its generated directory
 * (0.3.0 projects), otherwise compiled in memory from the specs as they were (ADR-034).
 * `undefined` when neither can be read, such as before the first spec.
 */
export async function indexAt(project: Project, commit: string) {
  const committed = await committedIndex(project, commit);
  if (committed) {
    return committed;
  }
  try {
    return await compiledAt(project, commit);
  } catch {
    return undefined;
  }
}
