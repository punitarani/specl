import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import picomatch from 'picomatch';
import { glob } from 'tinyglobby';

/** Converts a path to forward slashes, the form used in every specl file and report. */
export function toPosix(filePath: string): string {
  return filePath.split(path.sep).join('/');
}

/** Root-relative, sorted paths of the files matching `patterns`. */
export async function findFiles(
  root: string,
  patterns: readonly string[],
  ignore: readonly string[] = [],
): Promise<string[]> {
  if (patterns.length === 0) {
    return [];
  }
  const files = await glob([...patterns], { cwd: root, ignore: [...ignore], dot: true });
  return files.map(toPosix).toSorted();
}

/** The file's text, or `undefined` when it does not exist. */
export async function readTextIfExists(filePath: string): Promise<string | undefined> {
  try {
    return await readFile(filePath, 'utf8');
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined;
    }
    throw cause;
  }
}

/** Writes a text file, creating its directory first. */
export async function writeText(filePath: string, text: string): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, text);
}

export function toJsonText(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/** Reads many files without opening them all at once. Unreadable files are skipped. */
export async function readFiles(
  root: string,
  files: readonly string[],
): Promise<{ file: string; text: string }[]> {
  const batchSize = 64;
  const loaded: { file: string; text: string }[] = [];
  for (let start = 0; start < files.length; start += batchSize) {
    const batch = files.slice(start, start + batchSize);
    const texts = await Promise.all(batch.map((file) => readTextIfExists(path.join(root, file))));
    for (const [index, file] of batch.entries()) {
      const text = texts[index];
      if (text !== undefined) {
        loaded.push({ file, text });
      }
    }
  }
  return loaded;
}

/** A predicate that tells whether a root-relative path matches any of the globs. */
export function globMatcher(patterns: readonly string[]): (file: string) => boolean {
  return patterns.length === 0 ? () => false : picomatch([...patterns], { dot: true });
}
