import { recordRun } from '../../evidence/record-run.ts';
import { SpeclError } from '../../errors.ts';
import { listFlag, type Command } from '../command.ts';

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
    const { exitCode, written, moved, inputCount } = await recordRun(project, args, patterns, {
      warn,
    });
    if (inputCount === undefined) {
      report({ exitCode, reports: [], changedDuringRun: [] }, 'No report was recorded.');
      return exitCode;
    }
    if (written.length === 0) {
      warn(`specl: the command wrote no JUnit report matching ${patterns.join(', ')}.`);
    }
    const lines = [
      ...written.map(([file]) => `Recorded ${file} against ${inputCount} input files.`),
      ...moved.map((file) => `Left out, changed while the tests ran: ${file}`),
    ];
    report(
      { exitCode, reports: written.map(([file]) => file), changedDuringRun: moved },
      lines.join('\n'),
    );
    return exitCode;
  },
};
