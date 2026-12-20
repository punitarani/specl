import { formatProblem } from '../../evidence/report.ts';
import { judgeContract } from '../../evidence/verdict.ts';
import { hasErrors } from '../../model/problem.ts';
import { traceProject } from '../../trace/scan.ts';
import { requireContract, type Command } from '../command.ts';

const AUTOMATED = new Set(['test', 'property', 'model']);

export const traceCommand: Command = {
  name: 'trace',
  summary: 'Check that every active criterion verified by a test is named by one.',
  usage: '',
  async run({ project, report }) {
    const contract = await requireContract(project);
    const trace = await traceProject(project, contract);
    const results = judgeContract({
      contract,
      links: trace.links,
      tests: [],
      recipes: new Map(),
      attestations: new Map(),
      outdatedAttestations: new Set(),
      commit: null,
      // Gate every tier, so a criterion proven nightly is checked for a link like any other.
      tiers: project.config.tiers,
      gatedTier: project.config.tiers.at(-1),
    }).filter((result) => AUTOMATED.has(result.kind) && result.status !== 'draft');
    const missing = results.filter((result) => result.status !== 'linked');
    const lines = results.map((result) => {
      const where = result.links.map((link) => `${link.file}:${link.line}`).join(', ');
      const linked = result.status === 'linked';
      const detail = linked ? where : [where, result.reason].filter(Boolean).join(' - ');
      return `${linked ? '✓' : '✗'} ${result.criterion}  ${detail}`;
    });
    const ok = missing.length === 0 && !hasErrors(trace.problems);
    const summary = `${results.length - missing.length} of ${results.length} criteria are linked to a test.`;
    report(
      { ok, results, problems: trace.problems },
      [...lines, ...trace.problems.map(formatProblem), summary].join('\n'),
    );
    return ok ? 0 : 1;
  },
};
