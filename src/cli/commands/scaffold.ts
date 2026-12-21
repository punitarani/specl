import path from 'node:path';
import { SpeclError } from '../../errors.ts';
import { writeText } from '../../fs.ts';
import { canonicalId } from '../../model/ids.ts';
import { FRAMEWORKS, scaffoldTests, type Framework } from '../../scaffold.ts';
import { traceProject } from '../../trace/scan.ts';
import { requireContract, stringFlag, type Command } from '../command.ts';

function frameworkFrom(name: string): Framework {
  const framework = FRAMEWORKS.find((candidate) => candidate === name);
  if (!framework) {
    throw new SpeclError(`Unknown framework "${name}". Known: ${FRAMEWORKS.join(', ')}.`);
  }
  return framework;
}

export const scaffoldCommand: Command = {
  name: 'scaffold',
  summary: 'Print pending test skeletons, named by criterion ID, for criteria no test names yet.',
  usage: '[criterion-id]... [--framework vitest|jest|playwright|pytest] [--out <file>]',
  options: { framework: { type: 'string' }, out: { type: 'string' } },
  async run({ project, args, flags, report }) {
    const contract = await requireContract(project);
    const { links } = await traceProject(project, contract);
    const wanted = new Set(args.map(canonicalId));
    const entries = contract.criteria.filter((entry) =>
      wanted.size > 0
        ? wanted.has(entry.id)
        : entry.criterion.status !== 'deprecated' && !links.has(entry.id),
    );
    const code = scaffoldTests(entries, frameworkFrom(stringFlag(flags, 'framework') ?? 'vitest'));
    const out = stringFlag(flags, 'out');
    if (out && code !== '') {
      await writeText(path.resolve(project.root, out), code);
    }
    const nothing = 'Nothing to scaffold: every test criterion is already named by a test.';
    report(
      { criteria: entries.map((entry) => entry.id), code, out },
      code === '' ? nothing : out ? `Wrote ${out}.` : code,
    );
    return 0;
  },
};
