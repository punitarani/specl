import { spawn, type ChildProcess } from 'node:child_process';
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

/**
 * Stops a command and everything it started. On POSIX the command runs in its own process group,
 * so one signal reaches the shell and its children. On Windows `taskkill /T` walks the tree.
 */
export function killTree(child: ChildProcess): void {
  if (child.pid === undefined) {
    return;
  }
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      process.kill(-child.pid, 'SIGKILL');
    }
  } catch {
    child.kill('SIGKILL');
  }
}

/**
 * Runs a command line with its output on standard error, and stops it once it outlives the limit.
 * The command runs in its own process group, which a Ctrl-C at the terminal does not reach, so a
 * SIGINT or SIGTERM to specl stops it here. The caller decides when specl itself exits.
 */
export function runBounded(
  command: string,
  cwd: string,
  timeoutMs: number,
): Promise<{ code: number; timedOut: boolean }> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, {
      cwd,
      shell: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 2, 2],
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, timeoutMs);
    const interrupt = (): void => killTree(child);
    process.on('SIGINT', interrupt);
    process.on('SIGTERM', interrupt);
    const settle = (): void => {
      clearTimeout(timer);
      process.off('SIGINT', interrupt);
      process.off('SIGTERM', interrupt);
    };
    child.on('error', (cause) => {
      settle();
      reject(new SpeclError(`Could not start "${command}": ${cause.message}`, { cause }));
    });
    child.on('close', (code) => {
      settle();
      resolve({ code: code ?? 1, timedOut });
    });
  });
}
