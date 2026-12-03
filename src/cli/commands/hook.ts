import { hookRefusal } from '../../adapters/claude-hook.ts';
import type { Command } from '../command.ts';

/** Exit code a Claude Code PreToolUse hook uses to block the tool call and show stderr to the agent. */
const BLOCK = 2;

export const hookCommand: Command = {
  name: 'hook',
  summary: 'Claude Code PreToolUse hook: refuses edits to generated files and attestations.',
  usage: '< hook-input.json',
  hidden: true,
  async run({ project, readInput, warn }) {
    let input: unknown;
    try {
      input = JSON.parse(await readInput());
    } catch {
      return 0;
    }
    const refusal = hookRefusal(project, input);
    if (refusal) {
      warn(refusal);
      return BLOCK;
    }
    return 0;
  },
};
