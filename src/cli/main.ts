import path from 'node:path';
import { parseArgs } from 'node:util';
import { SpeclError, messageOf } from '../errors.ts';
import { toJsonText } from '../fs.ts';
import { loadProject } from '../project.ts';
import { VERSION } from '../version.ts';
import { loadWorkspace } from '../workspace/load.ts';
import type { Command } from './command.ts';
import { stringFlag } from './command.ts';
import { attestCommand } from './commands/attest.ts';
import { briefCommand } from './commands/brief.ts';
import { compileCommand } from './commands/compile.ts';
import { contextCommand } from './commands/context.ts';
import { driftCommand } from './commands/drift.ts';
import { gateCommand, statusCommand } from './commands/gate.ts';
import { hookCommand } from './commands/hook.ts';
import { importCommand } from './commands/import.ts';
import { initCommand } from './commands/init.ts';
import { pathsCommand } from './commands/paths.ts';
import { readyCommand } from './commands/ready.ts';
import { plantedCommand } from './commands/planted.ts';
import { recordCommand } from './commands/record.ts';
import { runCommand } from './commands/run.ts';
import { scaffoldCommand } from './commands/scaffold.ts';
import { skillsCommand } from './commands/skills.ts';
import { traceCommand } from './commands/trace.ts';

/** How the CLI talks to the outside. Tests replace it to capture output. */
export interface Io {
  stdout(text: string): void;
  stderr(text: string): void;
  stdin(): Promise<string>;
}

const USAGE_ERROR = 2;

const COMMANDS: readonly Command[] = [
  initCommand,
  compileCommand,
  readyCommand,
  gateCommand,
  statusCommand,
  traceCommand,
  runCommand,
  recordCommand,
  plantedCommand,
  attestCommand,
  driftCommand,
  contextCommand,
  briefCommand,
  scaffoldCommand,
  pathsCommand,
  importCommand,
  skillsCommand,
  hookCommand,
];

const GLOBAL_OPTIONS = {
  cwd: { type: 'string' },
  config: { type: 'string' },
  json: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
} as const;

function overview(): string {
  const width = Math.max(...COMMANDS.map((command) => command.name.length));
  const commands = COMMANDS.filter((command) => !command.hidden).map(
    (command) => `  ${command.name.padEnd(width)}  ${command.summary}`,
  );
  return [
    `specl ${VERSION}: typed specs, and a gate that proves every criterion.`,
    '',
    'Usage: specl <command> [options]',
    '',
    'Commands:',
    ...commands,
    '',
    'Options for every command:',
    '  --json           Print the result as JSON',
    '  --cwd <dir>      Run in another directory',
    '  --config <file>  Use this config file',
    '  -h, --help       Show help for a command',
  ].join('\n');
}

function commandHelp(command: Command): string {
  return `Usage: specl ${command.name} ${command.usage}\n\n${command.summary}`;
}

async function runCommandLine(command: Command, rest: readonly string[], io: Io): Promise<number> {
  const { values, positionals } = parseArgs({
    args: [...rest],
    options: { ...GLOBAL_OPTIONS, ...command.options },
    allowPositionals: true,
  });
  if (values.help) {
    io.stdout(commandHelp(command));
    return 0;
  }
  const root = path.resolve(stringFlag(values, 'cwd') ?? '.');
  const common = {
    args: positionals,
    flags: values,
    report: (data: unknown, text: string) =>
      io.stdout(values.json ? toJsonText(data).trimEnd() : text),
    warn: io.stderr,
    readInput: io.stdin,
  };
  const configFile = stringFlag(values, 'config');
  const workspace = command.workspace && !configFile ? await loadWorkspace(root) : undefined;
  if (workspace && command.workspace) {
    return command.workspace({ ...common, workspace });
  }
  return command.run({ ...common, project: await loadProject(root, configFile) });
}

/** Runs the CLI with the given arguments and resolves to the process exit code. */
export async function main(argv: readonly string[], io: Io): Promise<number> {
  const [name, ...rest] = argv;
  if (name === undefined || name === 'help' || name === '--help' || name === '-h') {
    io.stdout(overview());
    return 0;
  }
  if (name === '--version' || name === '-v') {
    io.stdout(VERSION);
    return 0;
  }
  const command = COMMANDS.find((candidate) => candidate.name === name);
  if (!command) {
    io.stderr(`specl: unknown command "${name}".\n\n${overview()}`);
    return USAGE_ERROR;
  }
  try {
    return await runCommandLine(command, rest, io);
  } catch (cause) {
    return reportFailure(command, cause, io);
  }
}

/** Prints an expected failure, such as a bad flag or config, and gives its exit code. */
function reportFailure(command: Command, cause: unknown, io: Io): number {
  const expected =
    cause instanceof SpeclError || (cause as { code?: string }).code?.startsWith('ERR_PARSE_ARGS');
  if (!expected) {
    throw cause;
  }
  io.stderr(`specl: ${messageOf(cause)}`);
  return command.failureCode ?? USAGE_ERROR;
}
