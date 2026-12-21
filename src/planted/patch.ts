import { execFile } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { SpeclError } from '../errors.ts';

const run = promisify(execFile);

/** The root-relative files a unified diff changes, creates or deletes. */
export function filesOfPatch(text: string): string[] {
  const files = new Set<string>();
  for (const line of text.split('\n')) {
    const match = /^(?:---|\+\+\+) (?:[ab]\/)?(\S+)/.exec(line);
    if (match?.[1] && match[1] !== '/dev/null') {
      files.add(match[1]);
    }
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

/** Puts every file back exactly as it was, and removes the ones the patch created. */
async function restore(root: string, saved: Snapshot): Promise<void> {
  for (const [file, bytes] of saved) {
    const target = path.join(root, file);
    await (bytes === undefined ? rm(target, { force: true }) : writeFile(target, bytes));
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
      const detail = cause instanceof Error && 'stderr' in cause ? String(cause.stderr).trim() : '';
      throw new SpeclError(`The patch does not apply: ${detail || patchFile}`, { cause });
    }
    return await body();
  } finally {
    await restore(root, saved);
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
  }
}
