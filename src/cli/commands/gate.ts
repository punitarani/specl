import { SpeclError } from '../../errors.ts';
import { formatEvidence, renderReport } from '../../evidence/report.ts';
import { saveEvidence } from '../../evidence/store.ts';
import { saveTierRecord } from '../../evidence/tier-records.ts';
import { runGate, type GateOptions } from '../../gate.ts';
import type { Evidence } from '../../model/evidence.ts';
import type { Project } from '../../project.ts';
import { gateWorkspace } from '../../workspace/gate.ts';
import {
  listFlag,
  stringFlag,
  type Command,
  type Invocation,
  type WorkspaceInvocation,
} from '../command.ts';

const GATE_OPTIONS = {
  strict: { type: 'boolean' },
  junit: { type: 'string', multiple: true },
  base: { type: 'string' },
  run: { type: 'boolean' },
  breaks: { type: 'string' },
  'allow-spec-change': { type: 'boolean' },
  tier: { type: 'string' },
  label: { type: 'string', multiple: true },
  project: { type: 'string', multiple: true },
} as const;

function gateOptions({ flags, project }: Pick<Invocation, 'flags' | 'project'>): GateOptions {
  const base = stringFlag(flags, 'base');
  const tier = stringFlag(flags, 'tier');
  if (tier !== undefined && !project.config.tiers.includes(tier)) {
    const known = project.config.tiers.join(', ') || 'none';
    throw new SpeclError(`Unknown tier "${tier}". Tiers in the config: ${known}.`);
  }
  const labels = listFlag(flags, 'label');
  const breaks = stringFlag(flags, 'breaks');
  if (breaks !== undefined && breaks !== 'all') {
    throw new SpeclError(`Unknown --breaks "${breaks}". Use --breaks all to run every Break.`);
  }
  return {
    allBreaks: breaks === 'all',
    ...(tier ? { tier } : {}),
    ...(labels.length > 0 ? { labels } : {}),
    strict: flags.strict === true,
    junit: listFlag(flags, 'junit'),
    runRecipes: flags.run === true,
    allowSpecChange: flags['allow-spec-change'] === true,
    ...(base ? { base } : {}),
  };
}

/**
 * Runs the gate. A project without specs, or a label no criterion carries, is a mistake in how the
 * gate was called, not a verdict, so it is refused.
 */
async function judge(invocation: Invocation, options: GateOptions): Promise<Evidence> {
  const evidence = await runGate(invocation.project, options);
  const refused = evidence.problems.find(
    (problem) => problem.code === 'no-specs' || problem.code === 'label-unknown',
  );
  if (refused) {
    throw new SpeclError(refused.message);
  }
  return evidence;
}

export const gateCommand: Command = {
  name: 'gate',
  summary: 'Run every check and fail unless each criterion is proven. The command CI runs.',
  usage:
    '[--strict] [--run] [--breaks all] [--tier <name>] [--label <name>]... [--junit <glob>]... [--base <ref>] [--allow-spec-change] [--project <dir>]...',
  options: GATE_OPTIONS,
  async run(invocation) {
    const { project, report } = invocation;
    const options = gateOptions(invocation);
    const evidence = await judge(invocation, options);
    const { evidenceFile, reportFile } = await saveEvidence(
      project,
      evidence,
      renderReport(evidence),
    );
    if (options.tier) {
      await saveTierRecord(project, options.tier, evidence);
    }
    const verdict = evidence.ok ? 'Gate passed.' : 'Gate failed.';
    const text = `${formatEvidence(evidence)}\n\n${verdict} Evidence: ${evidenceFile}. Report: ${reportFile}.`;
    report(evidence, text);
    return evidence.ok ? 0 : 1;
  },
  workspace: (invocation) => workspaceGate(invocation, true),
};

export const statusCommand: Command = {
  name: 'status',
  summary: 'Show the status of every criterion without failing and without writing evidence.',
  usage: '[--strict] [--tier <name>] [--label <name>]... [--junit <glob>]... [--base <ref>]',
  options: GATE_OPTIONS,
  async run(invocation) {
    const { report } = invocation;
    const evidence = await judge(invocation, { ...gateOptions(invocation), runRecipes: false });
    report(evidence, formatEvidence(evidence));
    return 0;
  },
  workspace: (invocation) => workspaceGate(invocation, false),
};

/** The gate at a workspace root: every project, or the ones named with --project. */
async function workspaceGate(invocation: WorkspaceInvocation, save: boolean): Promise<number> {
  const { workspace, flags, report } = invocation;
  const tier = stringFlag(flags, 'tier');
  if (tier !== undefined && !workspace.members.some((m) => m.project.config.tiers.includes(tier))) {
    throw new SpeclError(`Unknown tier "${tier}". No project of this workspace lists it in tiers.`);
  }
  // A project that does not declare the tier has nothing in it, so it is gated without one.
  const flagsFor = (project: Project) =>
    tier !== undefined && !project.config.tiers.includes(tier)
      ? { ...flags, tier: undefined }
      : flags;
  const verdict = await gateWorkspace(workspace, {
    names: listFlag(flags, 'project'),
    save,
    options: (project: Project) => ({
      ...gateOptions({ flags: flagsFor(project), project }),
      ...(save ? {} : { runRecipes: false }),
    }),
  });
  const { text, ...data } = verdict;
  const ending = save ? `\n\n${verdict.ok ? 'Gate passed.' : 'Gate failed.'}` : '';
  report(data, `${text}${ending}`);
  return save && !verdict.ok ? 1 : 0;
}
