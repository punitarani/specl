import { stat } from 'node:fs/promises';
import path from 'node:path';
import { digestFile, recordFileOf, writeRunRecord } from './digest.ts';
import { currentInputs } from './freshness.ts';
import { SpeclError } from '../errors.ts';
import { findFiles } from '../fs.ts';
import { compileContract } from '../compile/contract.ts';
import type { Project } from '../project.ts';
import { traceProject } from '../trace/scan.ts';
import { runUserCommand, type Output } from '../cli/run-command.ts';

/**
 * The digest and write time of every file matching the report globs, by root-relative path. A
 * runner whose output does not vary still rewrites its report, so the time tells a new one apart.
 */
async function reportDigests(root: string, patterns: readonly string[]) {
  const digests = new Map<string, { digest: string | undefined; at: number }>();
  for (const file of await findFiles(root, patterns)) {
    const at = await stat(path.join(root, file)).then(
      (stats) => stats.mtimeMs,
      () => Number.NaN,
    );
    digests.set(file, { digest: await digestFile(root, file), at });
  }
  return digests;
}

/** Every file a criterion's proof depends on, with its digest now. */
async function allInputs(project: Project, exclude: readonly string[]) {
  const compiled = await compileContract(project);
  if (!compiled.ok) {
    throw new SpeclError('The specs have errors, so the inputs of the run are unknown.');
  }
  const { contract } = compiled;
  const { links } = await traceProject(project, contract);
  const files = new Map<string, string>();
  for (const inputs of (await currentInputs(project, contract, links, exclude)).values()) {
    for (const [file, digest] of inputs) {
      files.set(file, digest);
    }
  }
  return files;
}

/**
 * The inputs when the tests start, or `undefined` when the specs cannot be read. The tests still
 * run then, and their exit code is still the result: only the record is left out.
 */
async function inputsAtStart(
  project: Project,
  exclude: readonly string[],
  warn: (text: string) => void,
) {
  try {
    return await allInputs(project, exclude);
  } catch (cause) {
    if (!(cause instanceof SpeclError)) {
      throw cause;
    }
    warn(`specl: ${cause.message}\nspecl: the tests run, but no record is written.`);
    return undefined;
  }
}

/** What one recorded test run wrote and bound. */
export interface RecordedRun {
  exitCode: number;
  /** Reports the run wrote, by root-relative path, with their digests. */
  written: [string, string | undefined][];
  /** Input files that changed while the tests ran, so are left out of the record. */
  moved: string[];
  /** How many input files the record binds, or `undefined` when none was written. */
  inputCount?: number;
}

/**
 * Runs a test command and binds each JUnit report it writes to the inputs it ran on (ADR-018).
 * The command's exit code is the result; a record is left out when the specs cannot be read.
 */
export async function recordRun(
  project: Project,
  args: readonly string[],
  patterns: readonly string[],
  { warn, output = 'inherit' }: { warn: (text: string) => void; output?: Output },
): Promise<RecordedRun> {
  const exclude = [...patterns, ...patterns.map(recordFileOf)];
  const before = await reportDigests(project.root, patterns);
  const startedAt = new Date().toISOString();
  const started = await inputsAtStart(project, exclude, warn);
  const exitCode = await runUserCommand(args, project.root, output);
  if (!started) {
    return { exitCode, written: [], moved: [] };
  }
  const finished = await allInputs(project, exclude);
  const inputs = Object.fromEntries(
    Array.from(started).filter(([file, digest]) => finished.get(file) === digest),
  );
  const moved = Array.from(started.keys()).filter((file) => inputs[file] === undefined);
  const written = Array.from(await reportDigests(project.root, patterns))
    .filter(([file, now]) => {
      const was = before.get(file);
      return now.digest !== undefined && (now.digest !== was?.digest || now.at !== was.at);
    })
    .map(([file, now]): [string, string | undefined] => [file, now.digest]);
  for (const [file, digest = ''] of written) {
    const command = args.join(' ');
    await writeRunRecord(project.root, file, {
      speclRecord: 1,
      report: digest,
      command,
      startedAt,
      exitCode,
      inputs,
    });
  }
  return { exitCode, written, moved, inputCount: started.size };
}
