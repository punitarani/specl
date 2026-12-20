import { buildBrief, renderBrief } from '../../brief.ts';
import { SpeclError } from '../../errors.ts';
import { listFlag, stringFlag, type Command } from '../command.ts';

const DEFAULT_MAX_BYTES = 20_000;

function maxBytes(value: string | undefined): number {
  const bytes = Number(value ?? DEFAULT_MAX_BYTES);
  if (!Number.isInteger(bytes) || bytes < 1000) {
    throw new SpeclError('--max-bytes takes a whole number of at least 1000.');
  }
  return bytes;
}

export const briefCommand: Command = {
  name: 'brief',
  summary:
    'Print what a reviewer needs for the changes since a base: criteria, verdicts, tests, drift.',
  usage: '[--base <ref>] [--junit <glob>]... [--max-bytes <n>]',
  options: {
    base: { type: 'string' },
    junit: { type: 'string', multiple: true },
    'max-bytes': { type: 'string' },
  },
  async run({ project, flags, report }) {
    const limit = maxBytes(stringFlag(flags, 'max-bytes'));
    const base = stringFlag(flags, 'base');
    const brief = await buildBrief(project, {
      junit: listFlag(flags, 'junit'),
      strict: true,
      ...(base ? { base } : {}),
    });
    report(brief, renderBrief(brief, limit).trimEnd());
    return 0;
  },
};
