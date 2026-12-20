import { compileContract } from '../../compile/contract.ts';
import { buildOutputs, staleOutputs, writeOutputs } from '../../compile/output.ts';
import { formatProblem } from '../../evidence/report.ts';
import type { Command } from '../command.ts';

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

export const compileCommand: Command = {
  name: 'compile',
  summary: 'Validate every spec and write the JSON contract, readable Markdown and index.',
  usage: '[--check]',
  options: { check: { type: 'boolean' } },
  async run({ project, flags, report }) {
    const { contract, problems, ok } = await compileContract(project);
    const listed = problems.map(formatProblem);
    if (!ok) {
      report({ ok, problems, files: [] }, listed.join('\n'));
      return 1;
    }
    const outputs = buildOutputs(contract, project.config.outDir);
    const check = flags.check === true;
    const files = await (check ? staleOutputs(project, outputs) : writeOutputs(project, outputs));
    const failed = check && files.length > 0;
    const counts = `${plural(contract.specs.length, 'spec', 'specs')}, ${plural(contract.criteria.length, 'criterion', 'criteria')}`;
    const verb = { missing: 'wrote', changed: 'wrote', extra: 'removed' };
    const lines = files.map(({ file, state }) => `${check ? state : verb[state]} ${file}`);
    const verdict = check
      ? failed
        ? `Generated files are out of date. Run: ${project.config.command} compile`
        : `Generated files are up to date (${counts}).`
      : `Compiled ${counts} into ${project.config.outDir}. ${plural(files.length, 'file', 'files')} changed.`;
    report({ ok: !failed, problems, files }, [...listed, ...lines, verdict].join('\n'));
    return failed ? 1 : 0;
  },
};
