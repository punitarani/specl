import path from 'node:path';
import { SpeclError } from '../../errors.ts';
import { globMatcher, readTextIfExists } from '../../fs.ts';
import { recordFileOf } from '../../evidence/digest.ts';
import { canonicalId } from '../../model/ids.ts';
import { filesOfPatch, keepingFiles, withPatch } from '../../planted/patch.ts';
import type { Project } from '../../project.ts';
import { listFlag, requireContract, stringFlag, type Command } from '../command.ts';
import { runUserCommand } from '../run-command.ts';

/** Why the patch cannot prove anything, or `undefined` when it is planted in the code. */
async function refusal(
  project: Project,
  files: readonly string[],
  criterion: string | undefined,
): Promise<string | undefined> {
  if (files.length === 0) {
    return 'The patch changes no file.';
  }
  const { tests, specs } = project.config;
  const outside = files.filter(globMatcher([...tests, ...specs]));
  if (outside.length > 0) {
    return `A planted bug goes in the code, not in tests or specs: ${outside.join(', ')}.`;
  }
  if (criterion === undefined) {
    return undefined;
  }
  const contract = await requireContract(project);
  const entry = contract.criteria.find((candidate) => candidate.id === criterion);
  if (!entry) {
    return `No criterion ${criterion}.`;
  }
  return files.some(globMatcher(entry.scope))
    ? undefined
    : `The patch touches nothing in the scope of ${criterion} (${entry.scope.join(', ') || 'none'}).`;
}

/**
 * The test command without the patch, then with it when that passed. The JUnit reports, configured
 * or given with `--junit`, and their records are put back afterwards, so the gate never reads a run
 * of the planted bug.
 */
async function bothRuns(
  project: Project,
  run: {
    patchFile: string;
    files: readonly string[];
    command: readonly string[];
    junit: readonly string[];
  },
): Promise<{ baseline: number; patched: number | null }> {
  const junit = [...project.config.junit, ...run.junit];
  return keepingFiles(project.root, [...junit, ...junit.map(recordFileOf)], async () => {
    const baseline = await runUserCommand(run.command, project.root);
    if (baseline !== 0) {
      return { baseline, patched: null };
    }
    const patched = await withPatch(project.root, run.patchFile, run.files, () =>
      runUserCommand(run.command, project.root),
    );
    return { baseline, patched };
  });
}

export const plantedCommand: Command = {
  name: 'planted',
  summary: 'Check that the tests catch a known bug: apply a patch, run them, and restore the code.',
  usage: '<patch> [--criterion <id>] [--junit <glob>]... -- <test command>...',
  options: { criterion: { type: 'string' }, junit: { type: 'string', multiple: true } },
  async run({ project, args, flags, report }) {
    const [patch, ...command] = args;
    if (patch === undefined || command.length === 0) {
      throw new SpeclError(
        'Name a patch and the test command, such as: specl planted bug.patch -- pnpm test',
      );
    }
    const patchFile = path.resolve(project.root, patch);
    if ((await readTextIfExists(patchFile)) === undefined) {
      throw new SpeclError(`No patch at ${patch}.`);
    }
    const files = await filesOfPatch(project.root, patchFile);
    const criterion = stringFlag(flags, 'criterion');
    const refused = await refusal(
      project,
      files,
      criterion === undefined ? undefined : canonicalId(criterion),
    );
    if (refused) {
      throw new SpeclError(refused);
    }
    const junit = listFlag(flags, 'junit');
    const { baseline, patched } = await bothRuns(project, { patchFile, files, command, junit });
    if (patched === null) {
      report(
        { caught: false, baseline, patched, files },
        `The tests fail without the patch (exit ${baseline}), so a failure with it proves nothing.`,
      );
      return 1;
    }
    const caught = patched !== 0;
    const verdict = caught
      ? `planted bug caught: the tests fail with ${patch} applied (exit ${patched}).`
      : `planted bug missed: the tests pass with ${patch} applied.`;
    report({ caught, baseline, patched, files }, verdict);
    return caught ? 0 : 1;
  },
};
