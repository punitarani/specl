import { formatEvidence, formatProblem, renderReport } from '../evidence/report.ts';
import { saveEvidence } from '../evidence/store.ts';
import { saveTierRecord } from '../evidence/tier-records.ts';
import { SpeclError } from '../errors.ts';
import { runGate, type GateOptions } from '../gate.ts';
import type { Evidence } from '../model/evidence.ts';
import { hasErrors, type Problem } from '../model/problem.ts';
import type { Project } from '../project.ts';
import { allDuplicates } from './duplicates.ts';
import type { LoadedWorkspace, Member } from './load.ts';

/** One project's part of a workspace gate. */
interface ProjectVerdict {
  dir: string;
  ok: boolean;
  summary: Record<string, number>;
  evidenceFile?: string;
}

/** The verdict of a workspace gate: every gated project, the rest, and workspace-wide problems. */
export interface WorkspaceVerdict {
  ok: boolean;
  projects: ProjectVerdict[];
  notGated: string[];
  problems: Problem[];
  text: string;
}

/**
 * The projects named with `--project`, or all of them. A name that is not a project is refused,
 * and so is a workspace without a project: a gate that judged nothing is not a pass.
 */
function selected(workspace: LoadedWorkspace, names: readonly string[]): Member[] {
  if (workspace.members.length === 0) {
    throw new SpeclError(
      'The workspace holds no specl project. Check "projects" in specl.workspace.json.',
    );
  }
  const wanted = names.map((name) => name.replace(/\/$/, '') || '.');
  const unknown = wanted.filter((name) => !workspace.members.some((m) => m.dir === name));
  if (unknown.length > 0) {
    const known = workspace.members.map((member) => member.dir).join(', ');
    throw new SpeclError(
      `Not a project of this workspace: ${unknown.join(', ')}. Projects: ${known}.`,
    );
  }
  return wanted.length === 0
    ? workspace.members
    : workspace.members.filter((member) => wanted.includes(member.dir));
}

/** The label a `label-unknown` problem names. */
const labelOf = (problem: Problem) => /the label "([^"]+)"/.exec(problem.message)?.[1];

/**
 * A label that no gated project carries is a mistake in the call, so the gate is refused. A label
 * that only some projects carry is fine: the others judge none of their criteria.
 */
function refuseUnknownLabels(unknownIn: readonly Problem[][]): void {
  for (const problem of unknownIn[0] ?? []) {
    const label = labelOf(problem);
    if (unknownIn.every((problems) => problems.some((other) => labelOf(other) === label))) {
      throw new SpeclError(problem.message);
    }
  }
}

/** One project's gate run, before anything is saved. */
interface Judged {
  member: Member;
  options: GateOptions;
  evidence: Evidence;
}

/** Writes one project's evidence, and its tier record when a tier was gated. */
async function saveJudged({ member, options, evidence }: Judged): Promise<string> {
  const saved = await saveEvidence(member.project, evidence, renderReport(evidence));
  if (options.tier) {
    await saveTierRecord(member.project, options.tier, evidence);
  }
  return `${member.dir}/${saved.evidenceFile}`;
}

/**
 * Gates each selected project as its own gate would, with the same options, and passes only when
 * every one passes. IDs are checked across every project, gated or not. Every project's options
 * are read, and every refusal made, before any evidence or tier record is written.
 */
export async function gateWorkspace(
  workspace: LoadedWorkspace,
  {
    names,
    save,
    options,
  }: {
    names: readonly string[];
    save: boolean;
    options: (project: Project) => GateOptions;
  },
): Promise<WorkspaceVerdict> {
  const gated = selected(workspace, names);
  const planned = gated.map((member) => ({ member, options: options(member.project) }));
  const judged: Judged[] = [];
  for (const run of planned) {
    judged.push({ ...run, evidence: await runGate(run.member.project, run.options) });
  }
  refuseUnknownLabels(
    judged.map(({ evidence }) => evidence.problems.filter((p) => p.code === 'label-unknown')),
  );
  const projects: ProjectVerdict[] = [];
  for (const run of judged) {
    const evidenceFile = save ? await saveJudged(run) : undefined;
    const { dir } = run.member;
    const { ok, summary } = run.evidence;
    projects.push({ dir, ok, summary, ...(evidenceFile ? { evidenceFile } : {}) });
  }
  const sections = judged.map(
    ({ member, evidence }) => `== ${member.dir} ==\n${formatEvidence(evidence)}`,
  );
  const problems = await allDuplicates(workspace);
  const notGated = workspace.members.filter((m) => !gated.includes(m)).map((m) => m.dir);
  const ok = projects.every((project) => project.ok) && !hasErrors(problems);
  const passed = projects.filter((project) => project.ok).length;
  const tally = [
    `${projects.length} of ${workspace.members.length} projects gated: ${passed} passed, ${projects.length - passed} failed.`,
    ...(notGated.length > 0 ? [`Not gated: ${notGated.join(', ')}.`] : []),
  ];
  const text = [...sections, ...problems.map(formatProblem), tally.join(' ')].join('\n\n');
  return { ok, projects, notGated, problems, text };
}
