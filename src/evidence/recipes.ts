import { spawn, type ChildProcess } from 'node:child_process';
import type { CriterionEntry } from '../compile/types.ts';
import type { RecipeResult, StepResult } from '../model/evidence.ts';
import type { RecipeStep } from '../model/spec.ts';

/** How much of each output stream the evidence keeps. Expectations are checked against all of it. */
const OUTPUT_TAIL = 4000;
/** How much output one step may produce before the start of it is dropped. */
const OUTPUT_LIMIT = 16 * 1024 * 1024;
/** How long a killed command gets to close its output before specl stops waiting for it. */
const KILL_GRACE_MS = 2000;

interface CommandOutcome {
  exitCode: number | null;
  timedOut: boolean;
  stdout: string;
  stderr: string;
  durationMs: number;
}

/**
 * Stops a command and everything it started. On POSIX the command runs in its own process group,
 * so one signal reaches the shell and its children. On Windows `taskkill /T` walks the tree.
 */
function killTree(child: ChildProcess): void {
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

/** Runs one shell command to completion, or stops it when it outlives its timeout. */
function runCommand(command: string, cwd: string, timeoutMs: number): Promise<CommandOutcome> {
  return new Promise((resolve) => {
    const started = performance.now();
    const child = spawn(command, {
      cwd,
      shell: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const output = { stdout: '', stderr: '' };
    const timers: NodeJS.Timeout[] = [];
    let timedOut = false;
    let settled = false;
    const collect = (stream: 'stdout' | 'stderr') => (chunk: Buffer) => {
      output[stream] = (output[stream] + chunk.toString('utf8')).slice(-OUTPUT_LIMIT);
    };
    const interrupt = (): void => {
      killTree(child);
      process.exit(130);
    };
    const finish = (exitCode: number | null): void => {
      if (settled) {
        return;
      }
      settled = true;
      for (const timer of timers) {
        clearTimeout(timer);
      }
      process.off('SIGINT', interrupt);
      process.off('SIGTERM', interrupt);
      resolve({
        exitCode,
        timedOut,
        ...output,
        durationMs: Math.round(performance.now() - started),
      });
    };
    const expire = (): void => {
      timedOut = true;
      killTree(child);
      // A process that left the group can keep the pipes open. Do not wait for it.
      timers.push(setTimeout(() => finish(null), KILL_GRACE_MS));
    };
    timers.push(setTimeout(expire, timeoutMs));
    process.once('SIGINT', interrupt);
    process.once('SIGTERM', interrupt);
    child.stdout?.on('data', collect('stdout'));
    child.stderr?.on('data', collect('stderr'));
    child.on('error', (cause) => {
      output.stderr += cause.message;
      finish(null);
    });
    child.on('close', (exitCode) => finish(exitCode));
  });
}

/** Why a finished command does not meet the step's expectations, or `undefined` when it does. */
function stepFailure(step: RecipeStep, outcome: CommandOutcome): string | undefined {
  const { exitCode, stdoutIncludes = [], stdoutMatches } = step.expect;
  if (outcome.timedOut) {
    return `timed out after ${step.timeoutMs} ms`;
  }
  if (outcome.exitCode !== exitCode) {
    return `exit code ${outcome.exitCode}, expected ${exitCode}`;
  }
  const missing = stdoutIncludes.find((text) => !outcome.stdout.includes(text));
  if (missing !== undefined) {
    return `output does not include "${missing}"`;
  }
  // Multiline, so `^…$` matches one whole line even though output ends with a newline.
  if (stdoutMatches !== undefined && !new RegExp(stdoutMatches, 'm').test(outcome.stdout)) {
    return `output does not match /${stdoutMatches}/`;
  }
  return undefined;
}

async function runStep(step: RecipeStep, root: string): Promise<StepResult> {
  const outcome = await runCommand(step.run, root, step.timeoutMs);
  const failure = stepFailure(step, outcome);
  return {
    ...(step.name ? { name: step.name } : {}),
    run: step.run,
    ok: failure === undefined,
    ...outcome,
    stdout: outcome.stdout.slice(-OUTPUT_TAIL),
    stderr: outcome.stderr.slice(-OUTPUT_TAIL),
    ...(failure ? { failure } : {}),
  };
}

/**
 * Runs the recipe of one criterion: its steps in order, stopping at the first that fails. specl
 * only orchestrates. The commands themselves call whatever executor fits: curl, Hurl, Playwright,
 * Runme, bats or a plain script.
 */
export async function runRecipe(
  entry: CriterionEntry,
  root: string,
  commit: string | null,
  inputs?: Readonly<Record<string, string>>,
): Promise<RecipeResult> {
  const steps = entry.criterion.verify.kind === 'recipe' ? entry.criterion.verify.steps : [];
  const results: StepResult[] = [];
  for (const step of steps) {
    const result = await runStep(step, root);
    results.push(result);
    if (!result.ok) {
      break;
    }
  }
  return {
    criterion: entry.id,
    fingerprint: entry.fingerprint,
    ok: results.length === steps.length && results.every((result) => result.ok),
    commit,
    ranAt: new Date().toISOString(),
    steps: results,
    ...(inputs ? { inputs: { ...inputs } } : {}),
  };
}
