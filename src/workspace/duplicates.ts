import { compileContract } from '../compile/contract.ts';
import type { Contract } from '../compile/types.ts';
import { messageOf } from '../errors.ts';
import { error, warning, type Problem } from '../model/problem.ts';
import type { Project } from '../project.ts';
import { enclosingWorkspace, type LoadedWorkspace } from './load.ts';

/** The IDs one project declares: its criteria and its specs, with the file each comes from. */
export interface Declared {
  dir: string;
  ids: { id: string; kind: 'criterion' | 'spec'; source: string | undefined }[];
}

/** What a compiled contract declares. */
export function declaredIn(dir: string, contract: Contract): Declared {
  return {
    dir,
    ids: [
      ...contract.specs.map((spec) => ({
        id: spec.id,
        kind: 'spec' as const,
        source: spec.source,
      })),
      ...contract.criteria.map((entry) => ({
        id: entry.id,
        kind: 'criterion' as const,
        source: entry.source,
      })),
    ],
  };
}

/** What a member project declares, compiled in memory. Empty when its specs do not compile. */
async function declaredBy(dir: string, project: Project): Promise<Declared> {
  try {
    const { contract } = await compileContract(project);
    return declaredIn(dir, contract);
  } catch {
    return { dir, ids: [] };
  }
}

/**
 * Errors for each ID that `own` declares and another project declares too. Criterion IDs and spec
 * IDs are unique across a workspace, so a link, an attestation or a report always means one thing.
 */
export function duplicatesOf(own: Declared, others: readonly Declared[]): Problem[] {
  return own.ids.flatMap(({ id, kind, source }) => {
    const elsewhere = others
      .filter((other) => other.ids.some((entry) => entry.id === id && entry.kind === kind))
      .map((other) => other.dir);
    if (elsewhere.length === 0) {
      return [];
    }
    const message = `${kind === 'spec' ? 'Spec' : 'Criterion'} ${id} is also declared in ${elsewhere.join(', ')}. IDs are unique across the workspace.`;
    return [error('workspace-duplicate-id', message, source ? { file: source } : {})];
  });
}

/** The workspace that lists this project, or a warning when it cannot be read. */
async function workspaceAround(project: Project) {
  try {
    return { found: await enclosingWorkspace(project.root), problems: [] };
  } catch (cause) {
    const message = `The workspace above this project cannot be read, so IDs were not checked across it: ${messageOf(cause)}`;
    return { found: undefined, problems: [warning('workspace-unreadable', message)] };
  }
}

/**
 * Duplicates between this project and the other projects of the workspace that lists it, compiled
 * in memory, so nothing has to be committed (ADR-034). Empty outside a workspace. A sibling
 * project that cannot be loaded is a warning here, not a failure of this project.
 */
export async function workspaceProblems(project: Project, contract: Contract): Promise<Problem[]> {
  const { found, problems } = await workspaceAround(project);
  if (!found) {
    return problems;
  }
  const others = await Promise.all(
    found.workspace.members
      .filter((member) => member.dir !== found.dir)
      .map((member) => declaredBy(member.dir, member.project)),
  );
  return duplicatesOf(declaredIn(found.dir, contract), others);
}

/** Duplicates between every pair of projects in a workspace, each compiled in memory. */
export async function allDuplicates(workspace: LoadedWorkspace): Promise<Problem[]> {
  const declared = await Promise.all(
    workspace.members.map((member) => declaredBy(member.dir, member.project)),
  );
  return declared.flatMap((own) =>
    duplicatesOf(
      own,
      declared.filter((other) => other !== own),
    ),
  );
}
