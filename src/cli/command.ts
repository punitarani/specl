import type { ParseArgsConfig } from 'node:util';
import { compileContract } from '../compile/contract.ts';
import type { Contract } from '../compile/types.ts';
import { formatProblem } from '../evidence/report.ts';
import { SpeclError } from '../errors.ts';
import type { Project } from '../project.ts';
import type { LoadedWorkspace } from '../workspace/load.ts';

type Flags = Record<string, string | boolean | (string | boolean)[] | undefined>;

/** One run of one command: the project it runs in, its arguments, and how it answers. */
export interface Invocation {
  project: Project;
  /** Positional arguments after the command name. */
  args: string[];
  flags: Flags;
  /** Answers the caller: `data` as JSON when `--json` was passed, otherwise `text`. */
  report(data: unknown, text: string): void;
  /** Writes a line to standard error, for a message that is not the answer itself. */
  warn(text: string): void;
  /** Reads everything piped to standard input. */
  readInput(): Promise<string>;
}

/** One run of a command at the root of a workspace, where there is no single project. */
export interface WorkspaceInvocation extends Omit<Invocation, 'project'> {
  workspace: LoadedWorkspace;
}

export interface Command {
  name: string;
  summary: string;
  /** Arguments and flags, as shown after `specl <name>` in help. */
  usage: string;
  options?: NonNullable<ParseArgsConfig['options']>;
  /** Hidden commands are left out of the command list. */
  hidden?: boolean;
  /** The exit code when the command cannot run, such as a config that does not load. Defaults to 2. */
  failureCode?: number;
  /** Resolves to the process exit code: 0 for success, 1 for a failed check. */
  run(invocation: Invocation): Promise<number>;
  /** How the command runs at a workspace root. Commands without it run on the root as a project. */
  workspace?(invocation: WorkspaceInvocation): Promise<number>;
}

export function stringFlag(flags: Flags, name: string): string | undefined {
  const value = flags[name];
  return typeof value === 'string' ? value : undefined;
}

export function listFlag(flags: Flags, name: string): string[] {
  const value = flags[name];
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
}

/**
 * Compiles the contract for a command that cannot go on without a valid one. Throws with every
 * problem listed when a spec has errors.
 */
export async function requireContract(project: Project): Promise<Contract> {
  const compiled = await compileContract(project);
  const noSpecs = compiled.problems.find((problem) => problem.code === 'no-specs');
  if (noSpecs) {
    throw new SpeclError(noSpecs.message);
  }
  if (!compiled.ok) {
    const problems = compiled.problems.map(formatProblem).join('\n');
    throw new SpeclError(`The specs have errors. Fix them first:\n${problems}`);
  }
  return compiled.contract;
}
