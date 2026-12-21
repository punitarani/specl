import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { onTestFinished } from 'vitest';
import { main } from '../../src/cli/main.ts';

const run = promisify(execFile);
const REPOSITORY = path.join(import.meta.dirname, '..', '..');

/** What one CLI run printed and how it exited. */
export interface CliResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** A throwaway repository that the CLI runs in, in process. Removed when the test ends. */
export interface TempProject {
  root: string;
  write(files: Record<string, string>): Promise<void>;
  read(file: string): Promise<string>;
  exists(file: string): Promise<boolean>;
  /** Runs `specl <args>` in this project. */
  specl(...args: string[]): Promise<CliResult>;
  /** Runs `specl <args> --json` and parses what it printed. */
  json<T = Record<string, unknown>>(...args: string[]): Promise<T & { exitCode: number }>;
  /** Turns the project into a git repository with everything committed on `main`. */
  commitAll(message?: string): Promise<void>;
  /** Makes `import 'zod'` work in spec files by linking this repository's dependencies. */
  linkDependencies(): Promise<void>;
}

async function git(root: string, ...args: string[]): Promise<void> {
  const identity = ['-c', 'user.name=specl-test', '-c', 'user.email=specl-test@example.invalid'];
  await run('git', [...identity, '-c', 'commit.gpgsign=false', ...args], { cwd: root });
}

async function runCli(root: string, args: string[], input = ''): Promise<CliResult> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  // The global options go right after the command, so a `--` in the arguments still ends them.
  const [name = '', ...rest] = args;
  const code = await main([name, '--cwd', root, ...rest], {
    stdout: (text) => stdout.push(text),
    stderr: (text) => stderr.push(text),
    stdin: () => Promise.resolve(input),
  });
  return { code, stdout: stdout.join('\n'), stderr: stderr.join('\n') };
}

/** Sorts reports last, as a test runner writes them after the code and the tests exist. */
const isReport = ([file]: [string, string]): number => (file.endsWith('.xml') ? 1 : 0);

function projectAt(root: string): TempProject {
  const project: TempProject = {
    root,
    async write(entries) {
      const ordered = Object.entries(entries).toSorted((a, b) => isReport(a) - isReport(b));
      for (const [file, text] of ordered) {
        const target = path.join(root, file);
        await mkdir(path.dirname(target), { recursive: true });
        await writeFile(target, text);
      }
    },
    read: (file) => readFile(path.join(root, file), 'utf8'),
    exists: (file) =>
      readFile(path.join(root, file)).then(
        () => true,
        () => false,
      ),
    specl: (...args) => runCli(root, args),
    async json<T>(...args: string[]) {
      const [name = '', ...rest] = args;
      const result = await runCli(root, [name, '--json', ...rest]);
      return { ...(JSON.parse(result.stdout) as T), exitCode: result.code };
    },
    async commitAll(message = 'snapshot') {
      if (!(await project.exists('.git/HEAD'))) {
        await git(root, 'init', '--quiet', '--initial-branch=main');
      }
      await git(root, 'add', '--all');
      await git(root, 'commit', '--quiet', '--allow-empty', '--message', message);
    },
    linkDependencies: () =>
      symlink(path.join(REPOSITORY, 'node_modules'), path.join(root, 'node_modules')),
  };
  return project;
}

export async function createProject(files: Record<string, string> = {}): Promise<TempProject> {
  const root = await mkdtemp(path.join(tmpdir(), 'specl-test-'));
  onTestFinished(() => rm(root, { recursive: true, force: true }));
  const project = projectAt(root);
  await project.write(files);
  return project;
}

/** The same kind of handle for a package inside `project`, such as `services/api` in a monorepo. */
export function packageIn(project: TempProject, directory: string): TempProject {
  return projectAt(path.join(project.root, directory));
}

/** Runs the CLI with text piped to standard input, as a Claude Code hook does. */
export function speclWithInput(
  project: TempProject,
  input: string,
  ...args: string[]
): Promise<CliResult> {
  return runCli(project.root, args, input);
}

/** A JUnit report with one test case per entry. */
export function junitReport(cases: Record<string, 'passed' | 'failed' | 'skipped'>): string {
  const outcomes = {
    passed: '',
    failed: '<failure message="expected true"/>',
    skipped: '<skipped/>',
  };
  const body = Object.entries(cases)
    .map(([name, status]) => `<testcase name="${name}" time="0.01">${outcomes[status]}</testcase>`)
    .join('\n');
  return `<?xml version="1.0"?>\n<testsuites><testsuite name="suite">\n${body}\n</testsuite></testsuites>\n`;
}

/** A small spec in YAML: one criterion per entry, each proven by a test unless it says otherwise. */
export function cartSpec(criteria: string[] = [CART_001]): string {
  return ['id: cart', 'title: Cart', 'scope: [src/cart/**]', 'criteria:', ...criteria].join('\n');
}

export const CART_001 = `
  - id: CART-001
    title: Adding an item shows it in the cart
    when: the shopper adds an item
    then: the cart shows one item
    verify: test`;

export const CART_002 = `
  - id: CART-002
    title: Totals never go negative
    shall: The system shall never show a total below zero.
    verify: property`;
