import { buildBrief, renderBrief, type Brief } from '../../brief.ts';
import { changedSince, resolveBase } from '../../drift/git.ts';
import { SpeclError } from '../../errors.ts';
import { memberOf } from '../../workspace/load.ts';
import { listFlag, stringFlag, type Command, type WorkspaceInvocation } from '../command.ts';

const DEFAULT_MAX_BYTES = 20_000;

function maxBytes(value: string | undefined): number {
  const bytes = Number(value ?? DEFAULT_MAX_BYTES);
  if (!Number.isInteger(bytes) || bytes < 1000) {
    throw new SpeclError('--max-bytes takes a whole number of at least 1000.');
  }
  return bytes;
}

const OPTIONS = {
  base: { type: 'string' },
  junit: { type: 'string', multiple: true },
  'max-bytes': { type: 'string' },
} as const;

/** At a workspace root: one brief per project the diff touches, sharing the byte budget. */
async function workspaceBrief({ workspace, flags, report }: WorkspaceInvocation) {
  const limit = maxBytes(stringFlag(flags, 'max-bytes'));
  const base = stringFlag(flags, 'base');
  const briefs: { dir: string; brief: Brief }[] = [];
  for (const member of workspace.members) {
    const brief = await buildBrief(member.project, {
      junit: listFlag(flags, 'junit'),
      strict: true,
      ...(base ? { base } : {}),
    });
    if (brief.changed.length > 0) {
      briefs.push({ dir: member.dir, brief });
    }
  }
  const commit = await resolveBase(workspace.root, base);
  const changed = commit ? await changedSince(workspace.root, commit) : [];
  const outside = changed.filter((file) => !memberOf(workspace, file));
  const share = Math.max(1000, Math.floor(limit / Math.max(1, briefs.length)));
  const sections = briefs.map(
    ({ dir, brief }) => `# ${dir}\n\n${renderBrief(brief, share).trimEnd()}`,
  );
  const listed =
    outside.length > 0 ? [`# In no project\n\n${outside.map((f) => `- ${f}`).join('\n')}`] : [];
  report(
    { projects: briefs, outside },
    [...sections, ...listed].join('\n\n') || 'Nothing changed.',
  );
  return 0;
}

export const briefCommand: Command = {
  name: 'brief',
  summary:
    'Print what a reviewer needs for the changes since a base: criteria, verdicts, tests, drift.',
  usage: '[--base <ref>] [--junit <glob>]... [--max-bytes <n>]',
  options: OPTIONS,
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
  workspace: workspaceBrief,
};
