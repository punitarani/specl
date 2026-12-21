import { describe, expect, it } from 'vitest';
import type { Evidence } from '../src/model/evidence.ts';
import { createProject, junitReport, packageIn, type TempProject } from './helpers/project.ts';

const CONFIG = JSON.stringify({ junit: ['reports/junit.xml'] });

function spec(specId: string, criterion: string): string {
  return [
    `id: ${specId}`,
    `title: ${specId}`,
    'scope: [src/**]',
    'criteria:',
    `  - id: ${criterion}`,
    '    title: It works',
    '    when: it runs',
    '    then: it works',
    '    verify: test',
  ].join('\n');
}

/** A Python package and a TypeScript package, each with a passing test for its criterion. */
async function monorepo(pyCriterion = 'API-001', tsCriterion = 'WEB-001') {
  const repo = await createProject({
    'specl.workspace.json': JSON.stringify({ projects: ['services/*', 'packages/*'] }),
    'packages/docs-only/README.md': '# not a specl project\n',
  });
  const python = packageIn(repo, 'services/api');
  await python.write({
    'specl.config.json': CONFIG,
    'specs/api.specl.yaml': spec('api', pyCriterion),
    'src/api.py': 'def api(): return 1\n',
    'tests/test_api.py': `def test_${pyCriterion.toLowerCase().replace('-', '_')}_works():\n    assert api() == 1\n`,
    'reports/junit.xml': junitReport({
      [`test_${pyCriterion.toLowerCase().replace('-', '_')}_works`]: 'passed',
    }),
  });
  const web = packageIn(repo, 'packages/web');
  await web.write({
    'specl.config.json': CONFIG,
    'specs/web.specl.yaml': spec('web', tsCriterion),
    'src/web.ts': 'export const web = () => 1;\n',
    'test/web.test.ts': `it('${tsCriterion}: works', () => expect(web()).toBe(1));\n`,
    'reports/junit.xml': junitReport({ [`${tsCriterion}: works`]: 'passed' }),
  });
  return { repo, python, web };
}

const codes = (evidence: { problems: { code: string }[] }) => evidence.problems.map((p) => p.code);

describe('workspace IDs', () => {
  it('WORK-001: the same criterion ID in two projects fails each project on its own', async () => {
    const { repo, python, web } = await monorepo('IDS-001', 'IDS-001');
    expect((await repo.specl('compile')).code).toBe(1);

    for (const pkg of [python, web] as TempProject[]) {
      const evidence = await pkg.json<Evidence>('gate', '--strict');
      expect(evidence.exitCode).toBe(1);
      const duplicate = evidence.problems.find((p) => p.code === 'workspace-duplicate-id');
      expect(duplicate?.message).toMatch(
        /Criterion IDS-001 is also declared in (services\/api|packages\/web)/,
      );
    }
    expect((await web.specl('compile')).code).toBe(1);
  });

  it('WORK-001: the same spec ID in two projects is an error too', async () => {
    const { repo, web } = await monorepo();
    await web.write({ 'specs/web.specl.yaml': spec('api', 'WEB-001') });
    const compiled = await repo.json<{ problems: { message: string }[] }>('compile');
    expect(compiled.exitCode).toBe(1);
    expect(compiled.problems.map((p) => p.message).join('\n')).toContain(
      'Spec api is also declared',
    );
  });

  it('WORK-001: distinct IDs compile and gate cleanly', async () => {
    const { repo, python } = await monorepo();
    expect((await repo.specl('compile')).code).toBe(0);
    const evidence = await python.json<Evidence>('gate', '--strict');
    expect(codes(evidence)).not.toContain('workspace-duplicate-id');
    expect(evidence.exitCode).toBe(0);
  });
});

describe('workspace compile', () => {
  it('WORK-002: compiling at the root compiles each project and writes the root index', async () => {
    const { repo, python, web } = await monorepo();
    const result = await repo.specl('compile');
    expect(result.code).toBe(0);
    expect(result.stderr).toContain(
      'packages/docs-only is listed in the workspace but holds no specl',
    );
    expect(await python.exists('specs/generated/index.json')).toBe(true);
    expect(await web.exists('specs/generated/INDEX.md')).toBe(true);

    const index = await repo.read('specs/workspace/INDEX.md');
    expect(index).toContain('## `services/api`');
    expect(index).toContain('[Project index](../../services/api/specs/generated/INDEX.md)');
    expect(index).toContain('| WEB-001 | It works');
    const json = JSON.parse(await repo.read('specs/workspace/index.json'));
    expect(json.projects.map((p: { dir: string }) => p.dir)).toEqual([
      'packages/web',
      'services/api',
    ]);

    expect((await repo.specl('compile', '--check')).code).toBe(0);
    await web.write({ 'specs/web.specl.yaml': spec('web', 'WEB-002') });
    expect((await repo.specl('compile', '--check')).code).toBe(1);
  });
});

interface WorkspaceVerdict {
  ok: boolean;
  projects: { dir: string; ok: boolean }[];
  notGated: string[];
  problems: { code: string }[];
}

describe('workspace gate', () => {
  it('WORK-003: the root gate passes only when every project passes', async () => {
    const { repo, web } = await monorepo();
    await repo.specl('compile');
    const green = await repo.json<WorkspaceVerdict>('gate', '--strict');
    expect(green).toMatchObject({ ok: true, exitCode: 0, notGated: [] });
    expect(green.projects.map((p) => [p.dir, p.ok])).toEqual([
      ['packages/web', true],
      ['services/api', true],
    ]);
    expect(await web.exists('.specl/evidence.json')).toBe(true);

    await web.write({ 'reports/junit.xml': junitReport({ 'WEB-001: works': 'failed' }) });
    const red = await repo.json<WorkspaceVerdict>('gate', '--strict');
    expect(red).toMatchObject({ ok: false, exitCode: 1 });
    expect((await repo.json<WorkspaceVerdict>('status', '--strict')).exitCode).toBe(0);
  });

  it('WORK-003: --project gates only those projects and never hides a duplicate', async () => {
    const { repo, web } = await monorepo();
    await repo.specl('compile');
    await web.write({ 'reports/junit.xml': junitReport({ 'WEB-001: works': 'failed' }) });
    const api = await repo.json<WorkspaceVerdict>('gate', '--strict', '--project', 'services/api');
    expect(api).toMatchObject({ ok: true, notGated: ['packages/web'] });
    expect(api.projects.map((p) => p.dir)).toEqual(['services/api']);

    // A duplicate between two projects fails the root gate even when neither is gated.
    const third = packageIn(repo, 'services/billing');
    await third.write({ 'specs/billing.specl.yaml': spec('billing', 'WEB-001') });
    await third.specl('compile');
    const dodge = await repo.json<WorkspaceVerdict>('gate', '--project', 'services/api');
    expect(dodge.ok).toBe(false);
    expect(dodge.problems.map((p) => p.code)).toContain('workspace-duplicate-id');

    expect((await repo.specl('gate', '--project', 'services/nope')).code).toBe(2);
  });
});

describe('workspace context and brief', () => {
  it('WORK-004: context at the root answers from the project that holds each file', async () => {
    const { repo } = await monorepo();
    await repo.specl('compile');
    const result = await repo.specl(
      'context',
      'services/api/src/api.py',
      'packages/web/src/web.ts',
      'tools/x.sh',
    );
    expect(result.code).toBe(0);
    expect(result.stdout).toContain('== services/api ==\nAPI-001');
    expect(result.stdout).toContain('spec: packages/web/specs/web.specl.yaml');
    expect(result.stdout).toContain('In no project:\n    tools/x.sh');
  });

  it('WORK-004: brief at the root covers each project the diff touches', async () => {
    const { repo, web } = await monorepo();
    await repo.specl('compile');
    await repo.commitAll();
    await web.write({ 'src/web.ts': 'export const web = () => 2;\n' });
    await repo.write({ 'tools/x.sh': 'echo\n' });
    const brief = await repo.json<{ projects: { dir: string }[]; outside: string[] }>(
      'brief',
      '--base',
      'main',
    );
    expect(brief.projects.map((p) => p.dir)).toEqual(['packages/web']);
    expect(brief.outside).toEqual(['tools/x.sh']);
    const text = (await repo.specl('brief', '--base', 'main')).stdout;
    expect(text).toContain('# packages/web');
    expect(text).toContain('WEB-001');
  });
});
