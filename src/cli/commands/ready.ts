import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { compileContract } from '../../compile/contract.ts';
import { formatProblem } from '../../evidence/report.ts';
import { error, hasErrors, type Problem } from '../../model/problem.ts';
import { readyProblems } from '../../ready.ts';
import type { Command } from '../command.ts';

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

/** A spec file as the contract names it: from the project root, with `/`, also when given absolute. */
const fromRoot = (root: string, file: string): string =>
  path.relative(root, path.resolve(root, file)).split(path.sep).join('/');

/**
 * An error for each named file that is no Markdown spec the config reads, such as a typo or a
 * `.md` file the "specs" globs do not match: it would otherwise pass as "0 specs ready".
 */
function unknownSpecs(
  wanted: ReadonlySet<string>,
  checked: ReadonlySet<string | undefined>,
  problems: readonly Problem[],
): Problem[] {
  return Array.from(wanted)
    .filter((file) => !checked.has(file) && !problems.some((problem) => problem.file === file))
    .map((file) =>
      error(
        'ready-not-a-spec',
        `${file} is not a Markdown spec this project reads. Check the path and the "specs" globs in the config.`,
        { file },
      ),
    );
}

export const readyCommand: Command = {
  name: 'ready',
  summary: 'Check that Markdown specs are ready to build from, before any code. Runs no tests.',
  usage: '[spec file]...',
  async run({ project, args, report }) {
    const compiled = await compileContract(project);
    const wanted = new Set(args.map((file) => fromRoot(project.root, file)));
    const specs = compiled.contract.specs.filter(
      (spec) => spec.source?.endsWith('.md') && (wanted.size === 0 || wanted.has(spec.source)),
    );
    const sources = new Set(specs.map((spec) => spec.source));
    // Only the specs being checked: a TypeScript spec's warnings are the gate's business, and so
    // are the problems of a Markdown spec that was not named. A named spec that does not compile
    // is in no contract, so its problems are kept by its file.
    const checked = (file: string): boolean =>
      sources.has(file) || (wanted.size === 0 ? file.endsWith('.md') : wanted.has(file));
    const problems = compiled.problems.filter(
      (problem) => problem.file === undefined || checked(problem.file),
    );
    problems.push(...unknownSpecs(wanted, sources, problems));
    for (const spec of specs) {
      const text = await readFile(path.join(project.root, spec.source ?? ''), 'utf8');
      const entries = compiled.contract.criteria.filter(
        (entry) => entry.specId === spec.id && entry.criterion.status !== 'deprecated',
      );
      problems.push(...readyProblems(spec, entries, text.split('\n').length));
    }
    const ok = !hasErrors(problems);
    const noun = specs.length === 1 ? 'spec' : 'specs';
    const summary = ok
      ? `${specs.length} Markdown ${noun} ready to build.`
      : `Not ready: ${plural(problems.filter((problem) => problem.severity === 'error').length, 'problem')} in ${specs.length} ${noun}.`;
    report(
      { ok, specs: specs.map((spec) => spec.source), problems },
      [...problems.map(formatProblem), summary].join('\n'),
    );
    return ok ? 0 : 1;
  },
};
