import { spawn } from 'node:child_process';
import { SpeclError } from '../errors.ts';

/** Where a command's output goes: the terminal, or standard error so `--json` stays clean. */
export type Output = 'inherit' | 'stderr';

/** Runs a command the user named, with the terminal attached. Resolves to its exit code. */
export function runUserCommand(
  command: readonly string[],
  cwd: string,
  output: Output = 'inherit',
): Promise<number> {
  const [program = '', ...rest] = command;
  return new Promise((resolve, reject) => {
    const child = spawn(program, rest, {
      cwd,
      stdio: output === 'inherit' ? 'inherit' : ['ignore', 2, 2],
      // One argument is a command line, such as "pnpm test && pnpm e2e".
      shell: command.length === 1 || process.platform === 'win32',
    });
    child.on('error', (cause) =>
      reject(new SpeclError(`Could not start "${program}": ${cause.message}`, { cause })),
    );
    child.on('close', (code) => resolve(code ?? 1));
  });
}
