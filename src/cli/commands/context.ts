import { kindLabel } from '../../compile/render-spec.ts';
import type { CriterionEntry } from '../../compile/types.ts';
import { contextFor } from '../../context.ts';
import { changedSince, resolveBase } from '../../drift/git.ts';
import { SpeclError } from '../../errors.ts';
import { statementLines } from '../../model/statement.ts';
import type { Project } from '../../project.ts';
import { requireContract, stringFlag, type Command } from '../command.ts';

async function changedFiles(project: Project, base: string | undefined): Promise<string[]> {
  const commit = await resolveBase(project.root, base ?? project.config.drift.base);
  if (!commit) {
    throw new SpeclError('No base commit found. Pass --base <ref>, or name the files.');
  }
  return changedSince(project.root, commit);
}

function describe(entry: CriterionEntry): string {
  const { criterion } = entry;
  const status = criterion.status === 'active' ? '' : `, ${criterion.status}`;
  const statement = statementLines(criterion).map((line) => `    ${line}`);
  return [
    `${entry.id}  ${criterion.title} (${kindLabel(criterion.verify.kind)}${status})`,
    ...statement,
    `    spec: ${entry.source}`,
  ].join('\n');
}

export const contextCommand: Command = {
  name: 'context',
  summary: 'List the criteria that govern the given files, or the files changed since a base.',
  usage: '[file]... [--changed] [--base <ref>]',
  options: { changed: { type: 'boolean' }, base: { type: 'string' } },
  async run({ project, args, flags, report }) {
    const contract = await requireContract(project);
    const useDiff = flags.changed === true || args.length === 0;
    const files = useDiff ? await changedFiles(project, stringFlag(flags, 'base')) : args;
    const { config } = project;
    const context = contextFor(files, contract, [
      ...config.docs,
      ...config.specs,
      `${config.outDir}/**`,
      `${config.attestationsDir}/**`,
    ]);
    const uncovered = context.uncovered.length
      ? [
          `Not governed by any criterion:\n${context.uncovered.map((file) => `    ${file}`).join('\n')}`,
        ]
      : [];
    const text = [...context.criteria.map(describe), ...uncovered].join('\n\n');
    report(
      {
        files: context.files,
        uncovered: context.uncovered,
        criteria: context.criteria.map(({ criterion, ...entry }) => ({ ...entry, ...criterion })),
      },
      text || 'No files to look up.',
    );
    return 0;
  },
};
