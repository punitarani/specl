import { IMPORT_FORMATS, importSpecs } from '../../adapters/import/index.ts';
import { importSpecl } from '../../adapters/import/specl.ts';
import { SpeclError } from '../../errors.ts';
import { stringFlag, type Command } from '../command.ts';

export const importCommand: Command = {
  name: 'import',
  summary:
    'Convert OpenSpec or Spec Kit specs into specl specs, or 0.x specl specs into Markdown. IDs are kept.',
  usage: `<${Object.keys(IMPORT_FORMATS).join('|')}|specl> [directory | spec files] [--out <dir>] [--status draft|active]`,
  options: { out: { type: 'string' }, status: { type: 'string' } },
  async run({ project, args, flags, report }) {
    const [format, directory] = args;
    if (format === 'specl') {
      const done = await importSpecl(project, args.slice(1));
      const lines = [
        ...done.converted.map(({ from, to }) => `converted ${from} -> ${to}`),
        ...done.kept.map(({ source, reason }) => `kept ${source}: ${reason}`),
      ];
      report(done, lines.join('\n') || 'No TypeScript, YAML or JSON specs to convert.');
      return 0;
    }
    const status = stringFlag(flags, 'status') ?? 'draft';
    if (!format || (status !== 'draft' && status !== 'active')) {
      throw new SpeclError(`Usage: specl import ${importCommand.usage}`);
    }
    const files = await importSpecs(project, {
      format,
      out: stringFlag(flags, 'out') ?? 'specs',
      status,
      ...(directory ? { directory } : {}),
    });
    const next = 'Review them, set each scope, then run: specl compile';
    report({ files }, [...files.map((file) => `wrote ${file}`), next].join('\n'));
    return 0;
  },
};
