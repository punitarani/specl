import { SpeclError } from '../../errors.ts';
import { formatEvidence, renderReport } from '../../evidence/report.ts';
import { saveEvidence } from '../../evidence/store.ts';
import { runGate, type GateOptions } from '../../gate.ts';
import type { Evidence } from '../../model/evidence.ts';
import { listFlag, stringFlag, type Command, type Invocation } from '../command.ts';

const GATE_OPTIONS = {
  strict: { type: 'boolean' },
  junit: { type: 'string', multiple: true },
  base: { type: 'string' },
  run: { type: 'boolean' },
  'allow-spec-change': { type: 'boolean' },
} as const;

function gateOptions(flags: Invocation['flags']): GateOptions {
  const base = stringFlag(flags, 'base');
  return {
    strict: flags.strict === true,
    junit: listFlag(flags, 'junit'),
    runRecipes: flags.run === true,
    allowSpecChange: flags['allow-spec-change'] === true,
    ...(base ? { base } : {}),
  };
}

/** Runs the gate. A project without specs is a broken setup, not a verdict, so it is refused. */
async function judge(invocation: Invocation, options: GateOptions): Promise<Evidence> {
  const evidence = await runGate(invocation.project, options);
  const noSpecs = evidence.problems.find((problem) => problem.code === 'no-specs');
  if (noSpecs) {
    throw new SpeclError(noSpecs.message);
  }
  return evidence;
}

export const gateCommand: Command = {
  name: 'gate',
  summary: 'Run every check and fail unless each criterion is proven. The command CI runs.',
  usage: '[--strict] [--run] [--junit <glob>]... [--base <ref>] [--allow-spec-change]',
  options: GATE_OPTIONS,
  async run(invocation) {
    const { project, flags, report } = invocation;
    const evidence = await judge(invocation, gateOptions(flags));
    const { evidenceFile, reportFile } = await saveEvidence(
      project,
      evidence,
      renderReport(evidence),
    );
    const verdict = evidence.ok ? 'Gate passed.' : 'Gate failed.';
    const text = `${formatEvidence(evidence)}\n\n${verdict} Evidence: ${evidenceFile}. Report: ${reportFile}.`;
    report(evidence, text);
    return evidence.ok ? 0 : 1;
  },
};

export const statusCommand: Command = {
  name: 'status',
  summary: 'Show the status of every criterion without failing and without writing evidence.',
  usage: '[--strict] [--junit <glob>]... [--base <ref>]',
  options: GATE_OPTIONS,
  async run(invocation) {
    const { flags, report } = invocation;
    const evidence = await judge(invocation, { ...gateOptions(flags), runRecipes: false });
    report(evidence, formatEvidence(evidence));
    return 0;
  },
};
