import { rm } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { runBounded } from '../cli/run-command.ts';
import type { CriterionEntry } from '../compile/types.ts';
import { parseJUnit } from '../evidence/junit.ts';
import { testsForProof } from '../evidence/proof-links.ts';
import { findFiles, readFiles, readTextIfExists, toJsonText, writeText } from '../fs.ts';
import type { Link, TestCase } from '../model/evidence.ts';
import { findKnownIds } from '../model/ids.ts';
import { filesOfPatch, keepingFiles, withPatch, withReplacement } from '../planted/patch.ts';
import type { Project } from '../project.ts';
import { breakInputs, testFilesOf, type PlacedBreak } from './inputs.ts';

const breakResultSchema = z.strictObject({
  key: z.string(),
  outcome: z.enum(['caught', 'missed', 'crashed']),
  detail: z.string(),
  inputs: z.record(z.string(), z.string()),
  ranAt: z.string(),
});

/** What running one Break found, bound to the content it ran on. */
export type BreakResult = z.output<typeof breakResultSchema>;

const breakFileSchema = z.strictObject({ breaks: z.array(breakResultSchema) });

const breakFile = (project: Project): string =>
  path.join(project.root, project.config.evidenceDir, 'breaks.json');

/** Results of earlier Break runs, by key (`CART-001#1`). */
export async function readBreakResults(project: Project): Promise<Map<string, BreakResult>> {
  const text = (await readTextIfExists(breakFile(project))) ?? '';
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = undefined;
  }
  const file = breakFileSchema.safeParse(parsed);
  return new Map((file.success ? file.data.breaks : []).map((result) => [result.key, result]));
}

async function saveBreakResults(project: Project, results: readonly BreakResult[]): Promise<void> {
  const merged = await readBreakResults(project);
  for (const result of results) {
    merged.set(result.key, result);
  }
  await writeText(breakFile(project), toJsonText({ breaks: Array.from(merged.values()) }));
}

/** A path quoted for the shell that runs the command: cmd.exe on Windows, sh elsewhere. */
function quoteFile(file: string, platform: NodeJS.Platform): string {
  if (platform === 'win32') {
    return `"${file.replaceAll('"', '""')}"`;
  }
  return `'${file.replaceAll("'", "'\\''")}'`;
}

/** The config's test command with `{files}` replaced by quoted test files, or removed. */
export function testCommand(
  command: string,
  files: readonly string[],
  platform: NodeJS.Platform = process.platform,
): string {
  const quoted = files.map((file) => quoteFile(file, platform)).join(' ');
  // A function, so a `$&` or `$'` in a file name is not read as a replacement pattern.
  return command.replaceAll('{files}', () => quoted).trim();
}

/** The results of the rule's tests: those that carry its ID, and those its Proof names. */
function ruleTests(entry: CriterionEntry, tests: readonly TestCase[]): TestCase[] {
  const known = new Set([entry.id]);
  const named = tests.filter(
    (test) => findKnownIds(`${test.suite ?? ''} ${test.name}`, known).length > 0,
  );
  return Array.from(new Set([...named, ...testsForProof(entry, tests)]));
}

/** Caught only when a linked test fails with an assertion; a crash or no failure is not caught. */
function outcomeOf(entry: CriterionEntry, tests: readonly TestCase[]) {
  const linked = ruleTests(entry, tests);
  const asserted = linked.find((test) => test.status === 'failed' && test.crash !== true);
  if (asserted) {
    return { outcome: 'caught' as const, detail: `${asserted.name} failed.` };
  }
  const crashed = linked.find((test) => test.status === 'failed');
  if (crashed) {
    const why = crashed.message ? `: ${crashed.message}` : '';
    return {
      outcome: 'crashed' as const,
      detail: `${crashed.name} failed with an error, not an assertion${why}.`,
    };
  }
  const detail =
    linked.length === 0
      ? 'No linked test has a result in the report.'
      : `Every linked test passed: ${linked.map((test) => test.name).join(', ')}.`;
  return { outcome: 'missed' as const, detail };
}

/**
 * How long the tests may run with one Break planted before they are stopped: ten minutes, or
 * `SPECL_BREAK_TIMEOUT_MS` when it is set.
 */
function breakTimeoutMs(): number {
  const set = Number(process.env['SPECL_BREAK_TIMEOUT_MS']);
  return Number.isFinite(set) && set > 0 ? set : 10 * 60_000;
}

/** The test results from one run with a Break planted, and whether the run had to be stopped. */
interface BreakRun {
  tests: TestCase[];
  timedOut: boolean;
}

/**
 * Plants the Break, runs the tests, and reads the reports they wrote, from the config's globs and
 * the gate's `--junit` ones. Restores every byte, those reports included.
 */
async function testsWithBreak(
  project: Project,
  placed: PlacedBreak,
  run: { command: string; junit: readonly string[] },
) {
  const { command } = run;
  const patterns = [...project.config.junit, ...run.junit];
  const plantAndRun = async (): Promise<BreakRun> => {
    for (const file of await findFiles(project.root, patterns)) {
      await rm(path.join(project.root, file), { force: true });
    }
    const { timedOut } = await runBounded(command, project.root, breakTimeoutMs());
    const reports = await readFiles(project.root, await findFiles(project.root, patterns));
    return { tests: reports.flatMap(({ text }) => parseJUnit(text)), timedOut };
  };
  const { plant } = placed;
  if ('patch' in plant) {
    const files = await filesOfPatch(project.root, plant.patch);
    return keepingFiles(project.root, patterns, () =>
      withPatch(project.root, plant.patch, files, plantAndRun),
    );
  }
  return keepingFiles(project.root, patterns, () =>
    withReplacement(project.root, plant, plantAndRun),
  );
}

/** Runs each Break with the config's test command and stores what it found. */
export async function runBreaks(
  project: Project,
  placed: readonly PlacedBreak[],
  links: ReadonlyMap<string, Link[]>,
  junit: readonly string[] = [],
): Promise<BreakResult[]> {
  const configured = project.config.test;
  if (!configured) {
    return [];
  }
  const results: BreakResult[] = [];
  for (const item of placed) {
    const inputs = await breakInputs(project, item, links);
    const command = testCommand(configured, testFilesOf(links, item.entry.id));
    const { tests, timedOut } = await testsWithBreak(project, item, { command, junit });
    const outcome = timedOut
      ? {
          outcome: 'crashed' as const,
          detail: `The tests did not finish within ${Math.round(breakTimeoutMs() / 1000)} s and were stopped.`,
        }
      : outcomeOf(item.entry, tests);
    results.push({
      key: item.key,
      ...outcome,
      inputs,
      ranAt: new Date().toISOString(),
    });
  }
  await saveBreakResults(project, results);
  return results;
}
