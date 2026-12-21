import { hookRefusal, workspaceHookRefusal } from '../../adapters/claude-hook.ts';
import type { Command, Invocation } from '../command.ts';

/** Exit code a Claude Code PreToolUse hook uses to block the tool call and show stderr to the agent. */
const BLOCK = 2;

/** Reads the hook call from standard input and blocks it when `refusalOf` gives a reason. */
async function decide(
  { readInput, warn }: Pick<Invocation, 'readInput' | 'warn'>,
  refusalOf: (input: unknown) => string | undefined,
): Promise<number> {
  let input: unknown;
  try {
    input = JSON.parse(await readInput());
  } catch {
    return 0;
  }
  const refusal = refusalOf(input);
  if (refusal) {
    warn(refusal);
    return BLOCK;
  }
  return 0;
}

export const hookCommand: Command = {
  name: 'hook',
  summary: 'Claude Code PreToolUse hook: refuses edits to generated files and attestations.',
  usage: '< hook-input.json',
  hidden: true,
  // 2 is BLOCK: a config or workspace file that fails to load would then block every edit,
  // the one that fixes it too. 1 lets the edit through and shows why the hook could not decide.
  failureCode: 1,
  run: (invocation) => decide(invocation, (input) => hookRefusal(invocation.project, input)),
  workspace: (invocation) =>
    decide(invocation, (input) => workspaceHookRefusal(invocation.workspace, input)),
};
