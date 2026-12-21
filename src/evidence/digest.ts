import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { globMatcher, readTextIfExists, toJsonText, writeText } from '../fs.ts';

/** SHA-256 of some bytes, in hex. */
function digestOf(content: string | Uint8Array): string {
  return createHash('sha256').update(content).digest('hex');
}

/** The digest of a root-relative file, or `undefined` when it cannot be read. */
export async function digestFile(root: string, file: string): Promise<string | undefined> {
  try {
    return digestOf(await readFile(path.join(root, file)));
  } catch {
    return undefined;
  }
}

/**
 * Written by `specl record` next to a JUnit report: the report's digest and the digest of every
 * input file as it was when the test command started. Binds the report's results to content.
 */
const runRecordSchema = z.strictObject({
  speclRecord: z.literal(1),
  report: z.string().describe('SHA-256 of the report this record belongs to.'),
  command: z.string(),
  startedAt: z.string(),
  exitCode: z.number().int().nullable(),
  inputs: z.record(z.string(), z.string()),
});

export type RunRecord = z.output<typeof runRecordSchema>;

/** Where the record of a root-relative report lives: next to it, so a cache restores both. */
export const recordFileOf = (report: string): string => `${report}.specl.json`;

/** Writes the record of a report. */
export async function writeRunRecord(root: string, file: string, record: RunRecord) {
  await writeText(path.join(root, recordFileOf(file)), toJsonText(record));
}

/**
 * The inputs recorded for a report, when a record sits next to it and was written for exactly
 * this report. A record of another report, or one that does not parse, binds nothing.
 */
export async function readRunInputs(
  root: string,
  report: string,
  reportText: string,
): Promise<Record<string, string> | undefined> {
  const text = await readTextIfExists(path.join(root, recordFileOf(report)));
  if (text === undefined) {
    return undefined;
  }
  try {
    const parsed = runRecordSchema.safeParse(JSON.parse(text));
    return parsed.success && parsed.data.report === digestOf(reportText)
      ? parsed.data.inputs
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The first file whose content is not what was recorded: changed, added since, or (when `counts`
 * it) removed since. `undefined` when everything matches.
 */
function contentChange(
  current: ReadonlyMap<string, string>,
  recorded: Readonly<Record<string, string>>,
  counts: (file: string) => boolean,
): string | undefined {
  for (const [file, digest] of current) {
    if (recorded[file] !== digest) {
      return file;
    }
  }
  return Object.keys(recorded).find((file) => counts(file) && !current.has(file));
}

/**
 * The first file of a criterion whose content differs from any of the records, or `undefined`
 * when all match. `current` holds the criterion's files now; `scope` its globs. `notInput` names
 * files that are left out of `current` without being removed, such as the reports a gate read.
 */
export function changedSinceRecorded(
  current: ReadonlyMap<string, string> | undefined,
  scope: readonly string[],
  records: readonly Readonly<Record<string, string>>[],
  notInput: (file: string) => boolean = () => false,
): string | undefined {
  if (!current) {
    return undefined;
  }
  const inScope = globMatcher(scope);
  const counts = (file: string): boolean => inScope(file) && !notInput(file);
  for (const record of records) {
    const file = contentChange(current, record, counts);
    if (file !== undefined) {
      return file;
    }
  }
  return undefined;
}
