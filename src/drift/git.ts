import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/** Runs git in `root`. Returns trimmed output, or `undefined` when git fails or is missing. */
async function git(root: string, args: readonly string[]): Promise<string | undefined> {
  try {
    const { stdout } = await run('git', [...args], { cwd: root, maxBuffer: 64 * 1024 * 1024 });
    return stdout.trimEnd();
  } catch {
    return undefined;
  }
}

function lines(output: string | undefined): string[] {
  return output ? output.split('\n').filter(Boolean) : [];
}

/** The current commit, or `null` outside a git repository or before the first commit. */
export async function headCommit(root: string): Promise<string | null> {
  return (await git(root, ['rev-parse', '--verify', 'HEAD'])) ?? null;
}

/**
 * Where `root` sits in its git repository: the repository's top directory, and the path of `root`
 * from there, such as `packages/web/`. Outside a repository, `root` itself with no path.
 */
export async function repositoryPlace(root: string): Promise<{ top: string; prefix: string }> {
  const up = await git(root, ['rev-parse', '--show-cdup']);
  const prefix = await git(root, ['rev-parse', '--show-prefix']);
  return up === undefined || prefix === undefined
    ? { top: root, prefix: '' }
    : { top: path.resolve(root, up), prefix };
}

export async function isDirty(root: string): Promise<boolean> {
  return ((await git(root, ['status', '--porcelain', '--', '.'])) ?? '') !== '';
}

function baseCandidates(configured: string | undefined): string[] {
  if (configured) {
    return [configured];
  }
  const pullRequestBase = process.env.GITHUB_BASE_REF;
  return [
    ...(pullRequestBase ? [`origin/${pullRequestBase}`] : []),
    'origin/HEAD',
    'origin/main',
    'origin/master',
    'main',
    'master',
  ];
}

/**
 * The commit to compare against: where the current branch left `configured`, or the main branch
 * when nothing is configured. `undefined` when no base can be found.
 */
export async function resolveBase(
  root: string,
  configured: string | undefined,
): Promise<string | undefined> {
  for (const candidate of baseCandidates(configured)) {
    const base = await git(root, ['merge-base', 'HEAD', candidate]);
    if (base) {
      return base;
    }
  }
  return undefined;
}

/**
 * Files under `root` that differ between `commit` and the working tree, including files not yet
 * tracked. Paths are relative to `root`, which may be a package inside a larger git repository.
 */
export async function changedSince(root: string, commit: string): Promise<string[]> {
  const tracked = await git(root, ['diff', '--name-only', '--no-renames', '--relative', commit]);
  const untracked = await git(root, ['ls-files', '--others', '--exclude-standard']);
  return Array.from(new Set([...lines(tracked), ...lines(untracked)])).toSorted();
}

/** The text of `file`, relative to `root`, as it was at `commit`. `undefined` when it did not exist. */
export async function fileAt(
  root: string,
  commit: string,
  file: string,
): Promise<string | undefined> {
  return git(root, ['show', `${commit}:./${file}`]);
}

/**
 * Tells whether git ignores a file under `root`, as it does tool caches and build output. Such
 * files are not code, so a change to one says nothing about a criterion. Outside a git repository
 * nothing is ignored.
 */
export async function ignoredByGit(root: string): Promise<(file: string) => boolean> {
  const listed = await git(root, [
    'ls-files',
    '--others',
    '--ignored',
    '--exclude-standard',
    '--directory',
    '-z',
  ]);
  const entries = (listed ?? '').split('\0').filter(Boolean);
  const files = new Set(entries.filter((entry) => !entry.endsWith('/')));
  const directories = entries.filter((entry) => entry.endsWith('/'));
  return (file) => files.has(file) || directories.some((directory) => file.startsWith(directory));
}
