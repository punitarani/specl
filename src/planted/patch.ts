import { execFile } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { SpeclError } from '../errors.ts';

const run = promisify(execFile);

/** What git printed on standard error, for a message. */
const stderrOf = (cause: unknown): string =>
  cause instanceof Error && 'stderr' in cause ? String(cause.stderr).trim() : '';

/** The directory of `root` inside its git repository, such as `packages/web/`. Empty at the top. */
async function repositoryPrefix(root: string): Promise<string> {
  try {
    return (await run('git', ['rev-parse', '--show-prefix'], { cwd: root })).stdout.trim();
  } catch {
    return '';
  }
}

/** The file names `git apply --numstat -z` lists: one entry per file, its name after two counts. */
async function numstatNames(root: string, args: readonly string[]): Promise<string[]> {
  const { stdout } = await run('git', ['apply', ...args, '--numstat', '-z'], { cwd: root });
  return stdout
    .split('\0')
    .filter(Boolean)
    .map((entry) => entry.split('\t').slice(2).join('\t'));
}

/**
 * The root-relative files a patch changes, creates, deletes or renames, as `git apply` reads them:
 * names with spaces or quotes are whole, and the paths of a `git diff` made at the top of the
 * repository are made relative to `root`. Read forward and in reverse, so a rename lists both names.
 */
export async function filesOfPatch(root: string, patchFile: string): Promise<string[]> {
  const prefix = await repositoryPrefix(root);
  const files = new Set<string>();
  try {
    for (const direction of [[], ['-R']]) {
      for (const name of await numstatNames(root, [...direction, patchFile])) {
        files.add(name.startsWith(prefix) ? name.slice(prefix.length) : name);
      }
    }
  } catch (cause) {
    throw new SpeclError(`The patch does not parse: ${stderrOf(cause) || patchFile}`, { cause });
  }
  return Array.from(files).toSorted();
}

/** The bytes of each file before the patch, or `undefined` for a file the patch creates. */
type Snapshot = Map<string, Buffer | undefined>;

async function snapshot(root: string, files: readonly string[]): Promise<Snapshot> {
  const saved: Snapshot = new Map();
  for (const file of files) {
    saved.set(file, await readFile(path.join(root, file)).catch(() => undefined));
  }
  return saved;
}

/** Puts one file back as it was, or removes it when the patch created it. */
async function restoreFile(target: string, bytes: Buffer | undefined): Promise<void> {
  if (bytes === undefined) {
    await rm(target, { force: true });
    return;
  }
  // git apply removes a directory that a deleted file leaves empty.
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, bytes);
}

/**
 * Puts every file back exactly as it was, and removes the ones the patch created. A file that
 * cannot be restored does not stop the others; the error names every such file.
 */
async function restore(root: string, saved: Snapshot): Promise<void> {
  const failed: string[] = [];
  for (const [file, bytes] of saved) {
    await restoreFile(path.join(root, file), bytes).catch(() => failed.push(file));
  }
  if (failed.length > 0) {
    throw new SpeclError(`Could not restore ${failed.join(', ')}. Restore them with git.`);
  }
}

/**
 * Applies the patch in place, runs `body`, and restores every touched file byte for byte, also
 * when `body` throws or the process is interrupted.
 */
export async function withPatch<T>(
  root: string,
  patchFile: string,
  files: readonly string[],
  body: () => Promise<T>,
): Promise<T> {
  const saved = await snapshot(root, files);
  const onSignal = () => {
    void restore(root, saved).finally(() => process.exit(130));
  };
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  try {
    try {
      await run('git', ['apply', '--whitespace=nowarn', patchFile], { cwd: root });
    } catch (cause) {
      throw new SpeclError(`The patch does not apply: ${stderrOf(cause) || patchFile}`, { cause });
    }
    return await body();
  } finally {
    try {
      await restore(root, saved);
    } finally {
      process.off('SIGINT', onSignal);
      process.off('SIGTERM', onSignal);
    }
  }
}
