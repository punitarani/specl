import { formatEvidence, formatProblem, renderReport } from '../evidence/report.ts';
import { saveEvidence } from '../evidence/store.ts';
import { saveTierRecord } from '../evidence/tier-records.ts';
import { SpeclError } from '../errors.ts';
import { runGate, type GateOptions } from '../gate.ts';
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

/** The projects named with `--project`, or all of them. A name that is not a project is refused. */
function selected(workspace: LoadedWorkspace, names: readonly string[]): Member[] {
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

/**
 * Gates each selected project as its own gate would, with the same options, and passes only when
 * every one passes. IDs are checked across every project, gated or not.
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
  const projects: ProjectVerdict[] = [];
  const sections: string[] = [];
  const unknownIn: Problem[][] = [];
  for (const member of gated) {
    const gateOptions = options(member.project);
    const evidence = await runGate(member.project, gateOptions);
    unknownIn.push(evidence.problems.filter((problem) => problem.code === 'label-unknown'));
    const saved = save
      ? await saveEvidence(member.project, evidence, renderReport(evidence))
      : undefined;
    if (save && gateOptions.tier) {
      await saveTierRecord(member.project, gateOptions.tier, evidence);
    }
    const evidenceFile = saved ? `${member.dir}/${saved.evidenceFile}` : undefined;
    projects.push({
      dir: member.dir,
      ok: evidence.ok,
      summary: evidence.summary,
      ...(evidenceFile ? { evidenceFile } : {}),
    });
    sections.push(`== ${member.dir} ==\n${formatEvidence(evidence)}`);
  }
  refuseUnknownLabels(unknownIn);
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
