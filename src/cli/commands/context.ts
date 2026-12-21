import { kindLabel } from '../../compile/render-spec.ts';
import type { CriterionEntry } from '../../compile/types.ts';
import { contextFor } from '../../context.ts';
import { changedSince, resolveBase } from '../../drift/git.ts';
import { SpeclError } from '../../errors.ts';
import { statementLines } from '../../model/statement.ts';
import type { Project } from '../../project.ts';
import { fromMember, memberOf, withinMember, type Member } from '../../workspace/load.ts';
import {
  requireContract,
  stringFlag,
  type Command,
  type Invocation,
  type WorkspaceInvocation,
} from '../command.ts';

async function changedFiles(root: string, base: string | undefined): Promise<string[]> {
  const commit = await resolveBase(root, base);
  if (!commit) {
    throw new SpeclError('No base commit found. Pass --base <ref>, or name the files.');
  }
  return changedSince(root, commit);
}

function describe(entry: CriterionEntry, prefix: string): string {
  const { criterion } = entry;
  const status = criterion.status === 'active' ? '' : `, ${criterion.status}`;
  const statement = statementLines(criterion).map((line) => `    ${line}`);
  return [
    `${entry.id}  ${criterion.title} (${kindLabel(criterion.verify.kind)}${status})`,
    ...statement,
    `    spec: ${prefix}${entry.source}`,
  ].join('\n');
}

/** The criteria that govern `files` in one project, as data and as text. */
async function lookUp(project: Project, files: readonly string[], prefix = '') {
  const contract = await requireContract(project);
  const { config } = project;
  const context = contextFor(files, contract, [
    ...config.docs,
    ...config.specs,
    `${config.outDir}/**`,
    `${config.attestationsDir}/**`,
  ]);
  const uncovered = context.uncovered.map((file) => `${prefix}${file}`);
  const listed = uncovered.length
    ? [`Not governed by any criterion:\n${uncovered.map((file) => `    ${file}`).join('\n')}`]
    : [];
  return {
    data: {
      files: context.files,
      uncovered: context.uncovered,
      criteria: context.criteria.map(({ criterion, ...entry }) => ({ ...entry, ...criterion })),
    },
    text: [...context.criteria.map((entry) => describe(entry, prefix)), ...listed].join('\n\n'),
  };
}

const wantsDiff = ({ flags, args }: Pick<Invocation, 'flags' | 'args'>): boolean =>
  flags.changed === true || args.length === 0;

/** At a workspace root: each file is looked up in the deepest project that holds it. */
async function workspaceContext({ workspace, flags, args, report }: WorkspaceInvocation) {
  const files = wantsDiff({ flags, args })
    ? await changedFiles(workspace.root, stringFlag(flags, 'base'))
    : args;
  const groups = new Map<Member, string[]>();
  const outside: string[] = [];
  for (const file of files) {
    const member = memberOf(workspace, file);
    if (member) {
      groups.set(member, [...(groups.get(member) ?? []), withinMember(member, file)]);
    } else {
      outside.push(file);
    }
  }
  const projects = [];
  const sections: string[] = [];
  for (const [member, own] of groups) {
    const prefix = fromMember(member, '');
    const { data, text } = await lookUp(member.project, own, prefix);
    projects.push({ dir: member.dir, ...data });
    sections.push(`== ${member.dir} ==\n${text}`);
  }
  if (outside.length > 0) {
    sections.push(`In no project:\n${outside.map((file) => `    ${file}`).join('\n')}`);
  }
  report({ projects, outside }, sections.join('\n\n') || 'No files to look up.');
  return 0;
}

export const contextCommand: Command = {
  name: 'context',
  summary: 'List the criteria that govern the given files, or the files changed since a base.',
  usage: '[file]... [--changed] [--base <ref>]',
  options: { changed: { type: 'boolean' }, base: { type: 'string' } },
  async run({ project, args, flags, report }) {
    const files = wantsDiff({ flags, args })
      ? await changedFiles(project.root, stringFlag(flags, 'base') ?? project.config.drift.base)
      : args;
    const { data, text } = await lookUp(project, files);
    report(data, text || 'No files to look up.');
    return 0;
  },
  workspace: workspaceContext,
};
