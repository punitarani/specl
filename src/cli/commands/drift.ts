import { checkDrift } from '../../drift/check.ts';
import { formatDrift, formatProblem } from '../../evidence/report.ts';
import { traceProject } from '../../trace/scan.ts';
import { requireContract, stringFlag, type Command } from '../command.ts';

export const driftCommand: Command = {
  name: 'drift',
  summary: 'Flag code that changed under a criterion while the criterion and its tests did not.',
  usage: '[--base <ref>] [--allow-spec-change]',
  options: { base: { type: 'string' }, 'allow-spec-change': { type: 'boolean' } },
  async run({ project, flags, report }) {
    const contract = await requireContract(project);
    const trace = await traceProject(project, contract);
    const base = stringFlag(flags, 'base');
    const { drift, problems } = await checkDrift(project, contract, trace.links, {
      allowSpecChange: flags['allow-spec-change'] === true,
      ...(base ? { base } : {}),
    });
    const ok = !drift.some((finding) => finding.severity === 'error');
    const lines = [...drift.map(formatDrift), ...problems.map(formatProblem)];
    report({ ok, drift, problems }, lines.join('\n') || 'No drift.');
    return ok ? 0 : 1;
  },
};
