import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { agentsBlock, upsertBlock } from '../../adapters/agents-md.ts';
import { withCommand } from '../../adapters/command.ts';
import { installClaudeHook } from '../../adapters/claude-hook.ts';
import { DEFAULT_SKILL_DIRS, installSkills } from '../../adapters/skills.ts';
import { compileContract } from '../../compile/contract.ts';
import { repositoryPlace } from '../../drift/git.ts';
import { findFiles, readTextIfExists, writeText } from '../../fs.ts';
import { packageRoot } from '../../package-root.ts';
import { loadProject, type Project } from '../../project.ts';
import { stringFlag, type Command } from '../command.ts';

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
  const configName = usesNode ? 'specl.config.ts' : 'specl.config.json';
  const hasSpecs = (await findFiles(root, config.specs, config.ignore)).length > 0;
  return [
    ...(configFile ? [] : await createFile(root, configName, configName)),
    ...(hasSpecs || skipExample
      ? []
      : await createFile(root, 'specs/example.specl.md', 'example.specl.md')),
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

/** Where GitHub looks for CODEOWNERS, in its order. It reads only the first file it finds. */
const CODEOWNERS_FILES = ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS'];

/** The CODEOWNERS file GitHub reads, with its text: the first that exists, or a new one. */
async function codeOwnersFile(root: string): Promise<{ name: string; text: string }> {
  for (const name of CODEOWNERS_FILES) {
    const text = await readTextIfExists(path.join(root, name));
    if (text !== undefined) {
      return { name, text };
    }
  }
  return { name: '.github/CODEOWNERS', text: '' };
}

/**
 * Makes `owner` a code owner of the specs, so a change to a rule waits for their review (ADR-035).
 * GitHub reads CODEOWNERS only at the top of the repository, with paths from there, so a project in
 * `packages/web` owns `/packages/web/specs/`. Changes nothing when the line is there.
 */
async function ownSpecs(root: string, owner: string): Promise<string[]> {
  const { top, prefix } = await repositoryPlace(root);
  const { name, text: existing } = await codeOwnersFile(top);
  const line = `/${prefix}specs/ ${owner.startsWith('@') ? owner : `@${owner}`}`;
  if (existing.split(/\r?\n/).some((entry) => entry.trim() === line)) {
    return [];
  }
  const separator = existing === '' || existing.endsWith('\n') ? '' : '\n';
  const file = path.join(top, name);
  await writeText(file, `${existing}${separator}${line}\n`);
  return [`updated ${path.relative(root, file).split(path.sep).join('/')}`];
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

/** Checks that the specs compile. Nothing is written: the gate compiles in memory (ADR-034). */
async function checkSpecs(root: string, configFile: string | undefined): Promise<string[]> {
  const project = await loadProject(root, configFile);
  const { contract, ok, problems } = await compileContract(project);
  const run = project.config.command;
  if (problems.some((problem) => problem.code === 'no-specs')) {
    return [`no specs yet: add one under specs/, then run ${run} ready`];
  }
  if (!ok) {
    return [`The specs have errors. Run: ${run} compile --check`];
  }
  const count = contract.specs.length;
  return [`checked ${count} ${count === 1 ? 'spec' : 'specs'}`];
}

const nextSteps = (run: string): string => `
Next:
  1. Plan a capability in specs/<name>.specl.md, then run: ${run} ready
  2. Build it, and point each rule's Proof at the test that proves it
  3. Run: ${run} gate --run`;

export const initCommand: Command = {
  name: 'init',
  summary: 'Set up specl here: config, a starter spec, agent instructions, skills and CI.',
  usage: '[--ci] [--guard] [--owner <@team>] [--skip-skills] [--skip-example]',
  options: {
    ci: { type: 'boolean' },
    owner: { type: 'string' },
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
    const owner = stringFlag(flags, 'owner');
    if (owner) {
      log.push(...(await ownSpecs(root, owner)));
    }
    if (flags.guard === true && (await installClaudeHook(root, config.command))) {
      log.push('updated .claude/settings.json');
    }
    log.push(...(await checkSpecs(root, project.configFile)));
    report({ changes: log }, `${log.join('\n')}\n${nextSteps(config.command)}`);
    return 0;
  },
};
