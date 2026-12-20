import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { agentsBlock, upsertBlock } from '../../adapters/agents-md.ts';
import { withCommand } from '../../adapters/command.ts';
import { installClaudeHook } from '../../adapters/claude-hook.ts';
import { DEFAULT_SKILL_DIRS, installSkills } from '../../adapters/skills.ts';
import { compileContract } from '../../compile/contract.ts';
import { buildOutputs, writeOutputs } from '../../compile/output.ts';
import { findFiles, readTextIfExists, writeText } from '../../fs.ts';
import { packageRoot } from '../../package-root.ts';
import { loadProject, type Project } from '../../project.ts';
import type { Command } from '../command.ts';

const template = (name: string): Promise<string> =>
  readFile(path.join(packageRoot(), 'templates', name), 'utf8');

/**
 * Writes a file from a template unless it already exists, with `command` in place of `npx specl`.
 * Returns what happened, for the log.
 */
async function createFile(
  root: string,
  file: string,
  templateName: string,
  command = 'npx specl',
): Promise<string[]> {
  if ((await readTextIfExists(path.join(root, file))) !== undefined) {
    return [];
  }
  await writeText(path.join(root, file), withCommand(await template(templateName), command));
  return [`created ${file}`];
}

async function writeStarterFiles(project: Project, skipExample: boolean): Promise<string[]> {
  const { root, config, configFile } = project;
  const usesNode = (await readTextIfExists(path.join(root, 'package.json'))) !== undefined;
  const extension = usesNode ? 'ts' : 'yaml';
  const configName = usesNode ? 'specl.config.ts' : 'specl.config.json';
  const hasSpecs = (await findFiles(root, config.specs, config.ignore)).length > 0;
  return [
    ...(configFile ? [] : await createFile(root, configName, configName)),
    ...(hasSpecs || skipExample
      ? []
      : [
          ...(await createFile(
            root,
            `specs/example.specl.${extension}`,
            `example.specl.${extension}`,
          )),
          ...(await createFile(root, 'specs/example.md', 'example.md')),
        ]),
  ];
}

async function writeAgentInstructions(project: Project): Promise<string[]> {
  const { root, config } = project;
  const block = agentsBlock(config);
  const agentsFile = path.join(root, 'AGENTS.md');
  const claudeFile = path.join(root, 'CLAUDE.md');
  await writeText(agentsFile, upsertBlock(await readTextIfExists(agentsFile), block));
  const claude = await readTextIfExists(claudeFile);
  if (claude === undefined) {
    await writeText(claudeFile, '@AGENTS.md\n');
  } else if (!claude.includes('AGENTS.md')) {
    await writeText(claudeFile, upsertBlock(claude, block));
  }
  return ['updated AGENTS.md', 'updated CLAUDE.md'];
}

async function ignoreEvidence(project: Project): Promise<string[]> {
  const file = path.join(project.root, '.gitignore');
  const entry = `${project.config.evidenceDir}/`;
  const existing = (await readTextIfExists(file)) ?? '';
  if (
    existing.split(/\r?\n/).some((line) => line.trim().replace(/\/$/, '') === entry.slice(0, -1))
  ) {
    return [];
  }
  const separator = existing === '' || existing.endsWith('\n') ? '' : '\n';
  await writeText(file, `${existing}${separator}${entry}\n`);
  return ['updated .gitignore'];
}

async function compileOnce(root: string, configFile: string | undefined): Promise<string[]> {
  const project = await loadProject(root, configFile);
  const { contract, ok, problems } = await compileContract(project);
  const run = project.config.command;
  if (problems.some((problem) => problem.code === 'no-specs')) {
    return [`no specs yet: add one under specs/, then run ${run} compile`];
  }
  if (!ok) {
    return [`The specs have errors. Run: ${run} compile`];
  }
  await writeOutputs(project, buildOutputs(contract, project.config.outDir));
  const count = contract.specs.length;
  return [`compiled ${count} ${count === 1 ? 'spec' : 'specs'} into ${project.config.outDir}`];
}

const nextSteps = (run: string): string => `
Next:
  1. Describe a capability in specs/*.specl.ts (or .yaml), then run: ${run} compile
  2. Name each test after the criterion it proves, such as it('EX-001: ...')
  3. Run: ${run} gate`;

export const initCommand: Command = {
  name: 'init',
  summary: 'Set up specl here: config, a starter spec, agent instructions, skills and CI.',
  usage: '[--ci] [--guard] [--skip-skills] [--skip-example]',
  options: {
    ci: { type: 'boolean' },
    guard: { type: 'boolean' },
    'skip-skills': { type: 'boolean' },
    'skip-example': { type: 'boolean' },
  },
  async run({ project: before, flags, report }) {
    const starter = await writeStarterFiles(before, flags['skip-example'] === true);
    const project = await loadProject(before.root, before.configFile);
    const { root, config } = project;
    const log = [
      ...starter,
      ...(await writeAgentInstructions(project)),
      ...(await ignoreEvidence(project)),
    ];
    if (flags['skip-skills'] !== true) {
      const installed = await installSkills(root, DEFAULT_SKILL_DIRS, config.command);
      log.push(...installed.map((skill) => `installed ${skill}`));
    }
    if (flags.ci === true) {
      const workflow = '.github/workflows/specl.yml';
      log.push(...(await createFile(root, workflow, 'github-workflow.yml', config.command)));
    }
    if (flags.guard === true && (await installClaudeHook(root, config.command))) {
      log.push('updated .claude/settings.json');
    }
    log.push(...(await compileOnce(root, project.configFile)));
    report({ changes: log }, `${log.join('\n')}\n${nextSteps(config.command)}`);
    return 0;
  },
};
