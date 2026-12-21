import { execFile } from 'node:child_process';
import { mkdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { SpeclError, messageOf } from '../errors.ts';
import { findFiles } from '../fs.ts';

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

/** Throws when the patch does not apply to the files as they are now. Changes nothing. */
export async function checkPatch(root: string, patchFile: string): Promise<void> {
  try {
    await run('git', ['apply', '--check', '--whitespace=nowarn', patchFile], { cwd: root });
  } catch (cause) {
    throw new SpeclError(`The patch does not apply: ${stderrOf(cause) || patchFile}`, { cause });
  }
}

/** A file's bytes and times before the patch, so a restored file looks untouched. */
interface Saved {
  bytes: Buffer;
  atime: Date;
  mtime: Date;
}

/** Each file before the patch, or `undefined` for a file the patch creates. */
type Snapshot = Map<string, Saved | undefined>;

async function savedFile(target: string): Promise<Saved | undefined> {
  try {
    const { atime, mtime } = await stat(target);
    return { bytes: await readFile(target), atime, mtime };
  } catch (cause) {
    // Only a file that is not there is one the patch creates. Restoring removes such a file, so a
    // file that is there but cannot be read stops the run before anything changes.
    const { code } = cause as NodeJS.ErrnoException;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      return undefined;
    }
    throw new SpeclError(`Could not read ${target} to restore it afterwards: ${messageOf(cause)}`, {
      cause,
    });
  }
}

async function snapshot(root: string, files: readonly string[]): Promise<Snapshot> {
  const saved: Snapshot = new Map();
  for (const file of files) {
    saved.set(file, await savedFile(path.join(root, file)));
  }
  return saved;
}

/** Puts one file back as it was, times included, or removes it when the patch created it. */
async function restoreFile(target: string, saved: Saved | undefined): Promise<void> {
  if (saved === undefined) {
    await rm(target, { force: true });
    return;
  }
  // git apply removes a directory that a deleted file leaves empty.
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, saved.bytes);
  // Freshness judged by file times would otherwise see every restored file as changed.
  await utimes(target, saved.atime, saved.mtime);
}

/**
 * Puts every file back exactly as it was, and removes the ones the patch created. A file that
 * cannot be restored does not stop the others; the error names every such file.
 */
async function restore(root: string, saved: Snapshot): Promise<void> {
  const failed: string[] = [];
  for (const [file, before] of saved) {
    await restoreFile(path.join(root, file), before).catch(() => failed.push(file));
  }
  if (failed.length > 0) {
    throw new SpeclError(`Could not restore ${failed.join(', ')}. Restore them with git.`);
  }
}

/** Restorations that a signal must still run before the process exits, outermost first. */
const pending = new Set<() => Promise<void>>();

/**
 * On SIGINT or SIGTERM, runs every pending restoration, the patched code and the kept reports
 * alike, and exits only once all of them are done. A second signal exits at once.
 */
function onSignal(): void {
  process.off('SIGINT', onSignal);
  process.off('SIGTERM', onSignal);
  const restorations = Array.from(pending, (restoreNow) => restoreNow().catch(() => undefined));
  void Promise.all(restorations).finally(() => process.exit(130));
}

/** Runs `body`, then `restoreNow`, also when `body` throws or a signal interrupts the process. */
async function restoring<T>(restoreNow: () => Promise<void>, body: () => Promise<T>): Promise<T> {
  if (pending.size === 0) {
    process.on('SIGINT', onSignal);
    process.on('SIGTERM', onSignal);
  }
  pending.add(restoreNow);
  try {
    return await body();
  } finally {
    try {
      await restoreNow();
    } finally {
      pending.delete(restoreNow);
      if (pending.size === 0) {
        process.off('SIGINT', onSignal);
        process.off('SIGTERM', onSignal);
      }
    }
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
  return restoring(
    () => restore(root, saved),
    async () => {
      try {
        await run('git', ['apply', '--whitespace=nowarn', patchFile], { cwd: root });
      } catch (cause) {
        throw new SpeclError(`The patch does not apply: ${stderrOf(cause) || patchFile}`, {
          cause,
        });
      }
      return body();
    },
  );
}

/**
 * Runs `body`, then puts the files matching `patterns` back as they were and removes any it
 * created, also when the process is interrupted. `specl planted` keeps the test reports this way,
 * so a gate never reads the run with the bug in it.
 */
export async function keepingFiles<T>(
  root: string,
  patterns: readonly string[],
  body: () => Promise<T>,
): Promise<T> {
  const saved = await snapshot(root, await findFiles(root, patterns));
  const restoreNow = async (): Promise<void> => {
    for (const file of await findFiles(root, patterns)) {
      if (!saved.has(file)) {
        saved.set(file, undefined);
      }
    }
    await restore(root, saved);
  };
  return restoring(restoreNow, body);
}

/**
 * Replaces the one occurrence of `from` with `to` in a root-relative file, runs `body`, and puts
 * the file back byte for byte, also when `body` throws or the process is interrupted.
 */
export async function withReplacement<T>(
  root: string,
  edit: { file: string; from: string; to: string },
  body: () => Promise<T>,
): Promise<T> {
  const saved = await snapshot(root, [edit.file]);
  const before = saved.get(edit.file);
  const text = before?.bytes.toString('utf8') ?? '';
  if (!before || text.split(edit.from).length !== 2) {
    throw new SpeclError(`The text of the Break does not occur exactly once in ${edit.file}.`);
  }
  return restoring(
    () => restore(root, saved),
    async () => {
      await writeFile(
        path.join(root, edit.file),
        text.replace(edit.from, () => edit.to),
      );
      return body();
    },
  );
}
