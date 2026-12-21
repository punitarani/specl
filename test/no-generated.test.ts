import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import type { Evidence } from '../src/model/evidence.ts';
import { createProject, type TempProject } from './helpers/project.ts';

const run = promisify(execFile);

async function git(project: TempProject, ...args: string[]): Promise<string> {
  const identity = ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid'];
  const { stdout } = await run('git', [...identity, ...args], { cwd: project.root }).catch(
    (cause: { stdout: string }) => cause,
  );
  return stdout;
}

const rule = (slug: string) =>
  [
    `### ${slug}: ${slug}`,
    '',
    `The invoice SHALL ${slug.replaceAll('-', ' ')}.`,
    `Proof: planned (step 1)`,
    '',
  ].join('\n');

const plan = (rules: string[]) =>
  [
    '---',
    'spec: invoices',
    'code: [src/**]',
    '---',
    '',
    '# Invoices',
    '',
    '## Rules',
    '',
    ...rules,
    '## Build order',
    '',
    `1. [ ] Totals: ${rules.map((text) => text.slice(4, text.indexOf(':'))).join(', ')}`,
    '',
  ].join('\n');

describe('no generated files', () => {
  it('the gate passes a project that keeps no generated directory', async () => {
    const project = await createProject({ 'specs/invoices.specl.md': plan([rule('round-once')]) });
    const evidence = await project.json<Evidence>('gate');
    expect(evidence.problems.filter((problem) => problem.code === 'generated-stale')).toEqual([]);
    expect(evidence.ok).toBe(true);
    expect(await project.exists('specs/generated')).toBe(false);
  });

  it('a project that keeps its generated directory is still checked', async () => {
    const project = await createProject({ 'specs/invoices.specl.md': plan([rule('round-once')]) });
    await project.specl('compile');
    await project.write({ 'specs/invoices.specl.md': plan([rule('round-once'), rule('add-tax')]) });
    const evidence = await project.json<Evidence>('gate');
    expect(evidence.problems.map((problem) => problem.code)).toContain('generated-stale');
  });

  it('two branches that each add a rule conflict only in the spec they both change', async () => {
    const project = await createProject({ 'specs/invoices.specl.md': plan([rule('round-once')]) });
    await project.commitAll();
    await git(project, 'checkout', '-q', '-b', 'tax');
    await project.write({ 'specs/invoices.specl.md': plan([rule('round-once'), rule('add-tax')]) });
    await git(project, 'commit', '-qam', 'tax');
    await git(project, 'checkout', '-q', 'main');
    await project.write({ 'specs/invoices.specl.md': plan([rule('round-once'), rule('add-fee')]) });
    await git(project, 'commit', '-qam', 'fee');
    await git(project, 'merge', '-q', 'tax');
    const conflicts = await git(project, 'diff', '--name-only', '--diff-filter=U');
    expect(conflicts.trim().split('\n')).toEqual(['specs/invoices.specl.md']);
  });
});
