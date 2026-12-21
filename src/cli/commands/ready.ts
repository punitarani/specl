import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { compileContract } from '../../compile/contract.ts';
import { formatProblem } from '../../evidence/report.ts';
import { hasErrors } from '../../model/problem.ts';
import { readyProblems } from '../../ready.ts';
import type { Command } from '../command.ts';

const plural = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

export const readyCommand: Command = {
  name: 'ready',
  summary: 'Check that Markdown specs are ready to build from, before any code. Runs no tests.',
  usage: '[spec file]...',
  async run({ project, args, report }) {
    const compiled = await compileContract(project);
    const wanted = new Set(args.map((file) => path.posix.normalize(file)));
    const specs = compiled.contract.specs.filter(
      (spec) => spec.source?.endsWith('.md') && (wanted.size === 0 || wanted.has(spec.source)),
    );
    const sources = new Set(specs.map((spec) => spec.source));
    // Only the specs being checked: a TypeScript spec's warnings are the gate's business.
    const problems = compiled.problems.filter(
      (problem) =>
        problem.file === undefined || sources.has(problem.file) || problem.file.endsWith('.md'),
    );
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
