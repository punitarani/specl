import { contextFor } from '../../context.ts';
import { allRules, contextText } from '../../context-text.ts';
import { changedSince, resolveBase } from '../../drift/git.ts';
import { SpeclError } from '../../errors.ts';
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
    text: [...contextText(context.criteria, contract, { files, prefix }), ...listed].join('\n\n'),
  };
}

const wantsDiff = ({ flags, args }: Pick<Invocation, 'flags' | 'args'>): boolean =>
  flags.changed === true || args.length === 0;

/** Every rule of a project with its status: the data of `context --all`. */
async function everyRule(project: Project) {
  const contract = await requireContract(project);
  const rules = contract.criteria.map((entry) => ({
    id: entry.id,
    status: entry.criterion.status,
    title: entry.criterion.title,
  }));
  return { rules, text: allRules(contract) };
}

/** `context --all` at a workspace root: every rule of every project, project by project. */
async function workspaceRules({ workspace, report }: WorkspaceInvocation) {
  const projects = [];
  const sections: string[] = [];
  for (const member of workspace.members) {
    const { rules, text } = await everyRule(member.project);
    projects.push({ dir: member.dir, rules });
    sections.push(`== ${member.dir} ==\n${text}`);
  }
  report({ projects }, sections.join('\n\n') || 'No projects.');
  return 0;
}

/** At a workspace root: each file is looked up in the deepest project that holds it. */
async function workspaceContext(invocation: WorkspaceInvocation) {
  if (invocation.flags.all === true) {
    return workspaceRules(invocation);
  }
  const { workspace, flags, args, report } = invocation;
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
  summary: 'List the rules that govern the given files, or the files changed since a base.',
  usage: '[file]... [--changed] [--base <ref>] [--all]',
  options: { changed: { type: 'boolean' }, base: { type: 'string' }, all: { type: 'boolean' } },
  async run({ project, args, flags, report }) {
    if (flags.all === true) {
      const { rules, text } = await everyRule(project);
      report({ rules }, text);
      return 0;
    }
    const files = wantsDiff({ flags, args })
      ? await changedFiles(project.root, stringFlag(flags, 'base') ?? project.config.drift.base)
      : args;
    const { data, text } = await lookUp(project, files);
    report(data, text || 'No files to look up.');
    return 0;
  },
  workspace: workspaceContext,
};
