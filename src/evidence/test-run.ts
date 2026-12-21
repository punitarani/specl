import { testCommand } from '../breaks/run.ts';
import { error, type Problem } from '../model/problem.ts';
import type { Project } from '../project.ts';
import { recordRun } from './record-run.ts';

/** Runs the config's test command once, recording its reports, before the gate reads them. */
export async function runConfiguredTests(
  project: Project,
  warn: (text: string) => void,
): Promise<Problem[]> {
  const { test } = project.config;
  if (!test) {
    return [];
  }
  const command = testCommand(test, []);
  const { exitCode } = await recordRun(project, [command], project.config.junit, {
    warn,
    output: 'stderr',
  });
  return exitCode === 0
    ? []
    : [
        error(
          'tests-failed',
          `The test command exited with ${exitCode}: ${command}. A failing test fails the gate even when no rule names it.`,
        ),
      ];
}
