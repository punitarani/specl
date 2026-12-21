import { digestFile, recordFileOf, writeRunRecord } from '../../evidence/digest.ts';
import { currentInputs } from '../../evidence/freshness.ts';
import { SpeclError } from '../../errors.ts';
import { findFiles } from '../../fs.ts';
import type { Project } from '../../project.ts';
import { traceProject } from '../../trace/scan.ts';
import { listFlag, requireContract, type Command, type Invocation } from '../command.ts';
import { runUserCommand } from '../run-command.ts';

/** The digest of every file matching the report globs, by root-relative path. */
async function reportDigests(root: string, patterns: readonly string[]) {
  const digests = new Map<string, string | undefined>();
  for (const file of await findFiles(root, patterns)) {
    digests.set(file, await digestFile(root, file));
  }
  return digests;
}

/** Every file a criterion's proof depends on, with its digest now. */
async function allInputs(project: Project, exclude: readonly string[]) {
  const contract = await requireContract(project);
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
  warn: Invocation['warn'],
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

export const recordCommand: Command = {
  name: 'record',
  summary: 'Run the tests and bind each JUnit report they write to the content they ran on.',
  usage: '[--junit <glob>]... -- <test command>...',
  options: { junit: { type: 'string', multiple: true } },
  async run({ project, args, flags, report, warn }) {
    if (args.length === 0) {
      throw new SpeclError('Name the test command after --, such as: specl record -- pnpm test');
    }
    const patterns = [...project.config.junit, ...listFlag(flags, 'junit')];
    if (patterns.length === 0) {
      throw new SpeclError(
        'No JUnit report is configured. List it under "junit", or pass --junit.',
      );
    }
    const exclude = [...patterns, ...patterns.map(recordFileOf)];
    const before = await reportDigests(project.root, patterns);
    const startedAt = new Date().toISOString();
    const started = await inputsAtStart(project, exclude, warn);
    const exitCode = await runUserCommand(args, project.root);
    if (!started) {
      report({ exitCode, reports: [], changedDuringRun: [] }, 'No report was recorded.');
      return exitCode;
    }
    const finished = await allInputs(project, exclude);
    const inputs = Object.fromEntries(
      Array.from(started).filter(([file, digest]) => finished.get(file) === digest),
    );
    const moved = Array.from(started.keys()).filter((file) => inputs[file] === undefined);
    const written = Array.from(await reportDigests(project.root, patterns)).filter(
      ([file, digest]) => digest !== undefined && digest !== before.get(file),
    );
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
    if (written.length === 0) {
      warn(`specl: the command wrote no JUnit report matching ${patterns.join(', ')}.`);
    }
    const lines = [
      ...written.map(([file]) => `Recorded ${file} against ${started.size} input files.`),
      ...moved.map((file) => `Left out, changed while the tests ran: ${file}`),
    ];
    report(
      { exitCode, reports: written.map(([file]) => file), changedDuringRun: moved },
      lines.join('\n'),
    );
    return exitCode;
  },
};
