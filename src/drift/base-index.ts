import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { compileContract } from '../compile/contract.ts';
import { buildIndex, type ContractIndex } from '../compile/render-index.ts';
import { loadProject, type Project } from '../project.ts';
import { fileAt } from './git.ts';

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
 * Where the tree of `commit` is unpacked. Under `node_modules` when the project has one, so a
 * TypeScript spec there still resolves its imports and no glob of the project reads the copy. The
 * name holds the project's directory too, so two projects of one repository never share a copy.
 */
async function checkoutDir(project: Project, commit: string): Promise<string> {
  const modules = path.join(project.root, 'node_modules');
  const parent = (await exists(modules))
    ? path.join(modules, '.cache', 'specl', 'base')
    : path.join(tmpdir(), 'specl-base');
  const where = createHash('sha256').update(path.resolve(project.root)).digest('hex').slice(0, 12);
  return path.join(parent, `${commit}-${where}`);
}

/** Unpacks the project's tree at `commit` once; later calls reuse it. */
async function unpack(project: Project, commit: string): Promise<string> {
  const dir = await checkoutDir(project, commit);
  const done = path.join(dir, '.specl-unpacked');
  if (await exists(done)) {
    return dir;
  }
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  const archive = `${dir}.tar`;
  // Run from the project's directory, `git archive <commit>` holds that directory's files only,
  // with paths from it. `<commit>:./` would be the directory's tree, narrowed to it once more.
  await run('git', ['archive', '--format=tar', '-o', archive, commit], {
    cwd: project.root,
  });
  await run('tar', ['-xf', archive, '-C', dir]);
  await rm(archive, { force: true });
  await mkdir(done);
  return dir;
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
    const dir = await unpack(project, commit);
    const base = await loadProject(dir, project.configFile);
    const compiled = await compileContract(base);
    return compiled.ok ? buildIndex(compiled.contract) : undefined;
  } catch {
    return undefined;
  }
}
