import { compileContract } from '../../compile/contract.ts';
import { buildOutputs, staleOutputs, writeOutputs } from '../../compile/output.ts';
import type { Contract } from '../../compile/types.ts';
import { formatProblem } from '../../evidence/report.ts';
import { hasErrors, type Problem } from '../../model/problem.ts';
import type { Project } from '../../project.ts';
import { workspaceProblems } from '../../workspace/duplicates.ts';
import {
  workspaceOutputs,
  staleWorkspaceOutputs,
  writeWorkspaceOutputs,
  type CompiledMember,
} from '../../workspace/index-output.ts';
import { declaredIn, duplicatesOf } from '../../workspace/duplicates.ts';
import type { Command, WorkspaceInvocation } from '../command.ts';

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

const VERB = { missing: 'wrote', changed: 'wrote', extra: 'removed' };

interface Compiled {
  contract: Contract;
  problems: Problem[];
  /** False when a spec has errors and nothing was written. */
  compiled: boolean;
  files: { file: string; state: keyof typeof VERB }[];
  lines: string[];
}

/** Compiles one project and writes, or with `check` compares, its generated directory. */
async function compileProject(project: Project, check: boolean): Promise<Compiled> {
  const { contract, problems, ok } = await compileContract(project);
  if (!ok) {
    return { contract, problems, compiled: false, files: [], lines: problems.map(formatProblem) };
  }
  const outputs = buildOutputs(contract, project.config.outDir);
  const files = await (check ? staleOutputs(project, outputs) : writeOutputs(project, outputs));
  const lines = files.map(({ file, state }) => `${check ? state : VERB[state]} ${file}`);
  return { contract, problems, compiled: true, files, lines };
}

function counts(contract: Contract): string {
  return `${plural(contract.specs.length, 'spec', 'specs')}, ${plural(contract.criteria.length, 'criterion', 'criteria')}`;
}

async function compileWorkspace({ workspace, flags, report, warn }: WorkspaceInvocation) {
  const check = flags.check === true;
  const results = [];
  for (const member of workspace.members) {
    results.push({ member, ...(await compileProject(member.project, check)) });
  }
  for (const dir of workspace.skipped) {
    warn(`specl: ${dir} is listed in the workspace but holds no specl config or specs. Skipped.`);
  }
  const declared = results.map(({ member, contract }) => declaredIn(member.dir, contract));
  const duplicates = declared.flatMap((own) =>
    duplicatesOf(
      own,
      declared.filter((other) => other !== own),
    ),
  );
  const compiled: CompiledMember[] = results.map(({ member, contract }) => ({
    dir: member.dir,
    outDir: member.project.config.outDir,
    contract,
  }));
  const outputs = workspaceOutputs(workspace, compiled);
  // A project that did not compile wrote nothing, so neither does the index: it would lose that
  // project's criteria.
  const everyCompiled = results.every((result) => result.compiled);
  const index = !everyCompiled
    ? []
    : await (check
        ? staleWorkspaceOutputs(workspace, outputs)
        : writeWorkspaceOutputs(workspace, outputs));
  const failed =
    results.some((result) => !result.compiled || (check && result.files.length > 0)) ||
    hasErrors(duplicates) ||
    (check && index.length > 0);
  const lines = [
    ...results.flatMap(({ member, lines: own, contract }) => [
      `${member.dir}: ${counts(contract)}`,
      ...own.map((line) => `  ${line}`),
    ]),
    ...duplicates.map(formatProblem),
    ...index.map((file) => `${check ? 'stale' : 'wrote'} ${file}`),
    failed
      ? 'Workspace compile failed.'
      : `Compiled ${plural(results.length, 'project', 'projects')}.`,
  ];
  const projects = results.map(({ member, problems, files }) => ({
    dir: member.dir,
    problems,
    files,
  }));
  report({ ok: !failed, projects, problems: duplicates, files: index }, lines.join('\n'));
  return failed ? 1 : 0;
}

export const compileCommand: Command = {
  name: 'compile',
  summary: 'Validate every spec and write the JSON contract, readable Markdown and index.',
  usage: '[--check]',
  options: { check: { type: 'boolean' } },
  async run({ project, flags, report }) {
    const check = flags.check === true;
    const result = await compileProject(project, check);
    if (!result.compiled) {
      report({ ok: false, problems: result.problems, files: [] }, result.lines.join('\n'));
      return 1;
    }
    const duplicates = await workspaceProblems(project, result.contract);
    const problems = [...result.problems, ...duplicates];
    const failed = (check && result.files.length > 0) || hasErrors(duplicates);
    const verdict = check
      ? result.files.length > 0
        ? `Generated files are out of date. Run: ${project.config.command} compile`
        : `Generated files are up to date (${counts(result.contract)}).`
      : `Compiled ${counts(result.contract)} into ${project.config.outDir}. ${plural(result.files.length, 'file', 'files')} changed.`;
    const listed = problems.map(formatProblem);
    report(
      { ok: !failed, problems, files: result.files },
      [...listed, ...result.lines, verdict].join('\n'),
    );
    return failed ? 1 : 0;
  },
  workspace: compileWorkspace,
};
